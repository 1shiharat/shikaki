// Run only after the backend has closed. Stage and installed app share a volume.
#import <AppKit/AppKit.h>
#import <stdio.h>
#import <signal.h>
#import <unistd.h>

static NSRunningApplication *launch(NSURL *app, NSArray<NSString *> *args) {
    NSWorkspaceOpenConfiguration *config = [NSWorkspaceOpenConfiguration configuration];
    config.arguments = args;
    NSDictionary *env = NSProcessInfo.processInfo.environment;
    if (env[@"SHIKAKI_HOME"]) config.environment = @{@"SHIKAKI_HOME":env[@"SHIKAKI_HOME"], @"HOME":env[@"HOME"]};
    config.createsNewApplicationInstance = YES;
    __block NSRunningApplication *started = nil;
    __block BOOL finished = NO;
    [[NSWorkspace sharedWorkspace] openApplicationAtURL:app configuration:config
        completionHandler:^(NSRunningApplication *running, NSError *error) {
            dispatch_async(dispatch_get_main_queue(), ^{ started = running; finished = YES; });
        }];
    while (!finished) {
        [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
    }
    return started;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 6) return 1;
        pid_t parent = atoi(argv[1]);
        if (parent <= 1) return 1;
        NSURL *installed = [NSURL fileURLWithPath:@(argv[2])];
        NSURL *staged = [NSURL fileURLWithPath:@(argv[3])];
        NSURL *stageDir = staged.URLByDeletingLastPathComponent;
        if (![installed.lastPathComponent isEqualToString:@"Shikaki.app"] ||
            ![staged.lastPathComponent isEqualToString:@"Shikaki.app"] ||
            ![stageDir.lastPathComponent hasPrefix:@".shikaki-"] ||
            ![stageDir.URLByDeletingLastPathComponent.path isEqual:installed.URLByDeletingLastPathComponent.path])
            return 1;
        NSString *token = @(argv[5]);
        if (![[NSUUID alloc] initWithUUIDString:token]) return 1;
        NSString *marker = [@(argv[4]) stringByAppendingPathComponent:[@"update-" stringByAppendingString:token]];
        NSFileManager *fm = NSFileManager.defaultManager;
        for (int i = 0; i < 300 && kill(parent, 0) == 0; i++) usleep(100000);
        if (kill(parent, 0) == 0) return 1;
        if (renamex_np(installed.fileSystemRepresentation, staged.fileSystemRepresentation, RENAME_SWAP)) {
            launch(installed, @[@"--update-rollback"]);
            [fm removeItemAtURL:staged error:NULL];
            rmdir(stageDir.fileSystemRepresentation);
            return 2;
        }
        NSRunningApplication *updated = launch(installed, @[[@"--update-health=" stringByAppendingString:token]]);
        // Never replace an app that's still running. Retain the original on timeout.
        for (int i = 0; i < 900; i++) {
            if ([fm fileExistsAtPath:marker]) {
                [fm removeItemAtPath:marker error:NULL];
                [fm removeItemAtURL:staged error:NULL];
                rmdir(staged.URLByDeletingLastPathComponent.fileSystemRepresentation);
                return 0;
            }
            if (!updated || updated.terminated) {
                if (!renamex_np(installed.fileSystemRepresentation, staged.fileSystemRepresentation, RENAME_SWAP)) {
                    launch(installed, @[@"--update-rollback"]);
                    // Staged is the version that would not start. The restored app no longer needs it.
                    [fm removeItemAtURL:staged error:NULL];
                    rmdir(stageDir.fileSystemRepresentation);
                }
                return 3;
            }
            [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
        }
        return 4;
    }
}
