#import <Foundation/Foundation.h>
#import <Speech/Speech.h>
#import <AVFoundation/AVFoundation.h>
static AVAudioEngine *engine;
static SFSpeechRecognitionTask *task;
static SFSpeechAudioBufferRecognitionRequest *request;
static NSString *partial;
static void finish(void) {
    [engine stop];
    if (!partial.length) exit(2);
    puts(partial.UTF8String);
    exit(0);
}
static void after(double seconds, dispatch_block_t block) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds*NSEC_PER_SEC)), dispatch_get_main_queue(), block);
}
// A conversation: words are reported as they come, until the app that started this one goes away.
static SFSpeechRecognizer *ears;
static NSLock *gate;
static NSString *known;
static BOOL held, off, tapped;
static int turn, failures;
static double told;
static void say(NSDictionary *line) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:line options:0 error:nil];
    fwrite(data.bytes, 1, data.length, stdout);
    fputc('\n', stdout);
    fflush(stdout);
}
static void give(NSString *reason) {
    say(@{ @"error": reason });
    exit(0);
}
static void rest(void) {
    turn++;
    [gate lock];
    SFSpeechAudioBufferRecognitionRequest *old = request;
    request = nil;
    [gate unlock];
    [old endAudio];
    [task cancel];
    task = nil;
}
static void hear(void) {
    rest();
    int mine = turn;
    double began = NSProcessInfo.processInfo.systemUptime;
    known = @"";
    SFSpeechAudioBufferRecognitionRequest *next = [SFSpeechAudioBufferRecognitionRequest new];
    next.requiresOnDeviceRecognition = YES;
    next.shouldReportPartialResults = YES;
    next.addsPunctuation = YES;
    if (!next.requiresOnDeviceRecognition) give(@"language");
    [gate lock];
    request = next;
    [gate unlock];
    say(@{ @"turn": @(mine) });
    task = [ears recognitionTaskWithRequest:next resultHandler:^(SFSpeechRecognitionResult *result, NSError *err) {
        if (mine != turn) return;
        if (result) known = result.bestTranscription.formattedString;
        BOOL over = err || result.isFinal;
        if (known.length) { failures = 0; say(@{ @"text": known, @"final": @(over) }); }
        if (!over) return;
        // Silence also ends a recognition. Only one that ends at once again and again is broken.
        if (!known.length && NSProcessInfo.processInfo.systemUptime - began < 1 && ++failures > 5) give(@"engine");
        after(err ? 0.3 : 0, ^{ if (mine == turn) hear(); });
    }];
}
static void openEars(void) {
    AVAudioInputNode *input = engine.inputNode;
    if (tapped) [input removeTapOnBus:0];
    tapped = NO;
    AVAudioFormat *format = [input outputFormatForBus:0];
    if (!format.channelCount || !format.sampleRate) give(@"noMic");
    [input installTapOnBus:0 bufferSize:1024 format:format block:^(AVAudioPCMBuffer *buffer, AVAudioTime *time) {
        [gate lock];
        [request appendAudioPCMBuffer:buffer];
        [gate unlock];
        double now = NSProcessInfo.processInfo.systemUptime;
        if (now - told < 0.1 || !buffer.floatChannelData) return;
        told = now;
        double sum = 0;
        for (AVAudioFrameCount i = 0; i < buffer.frameLength; i++) sum += buffer.floatChannelData[0][i] * buffer.floatChannelData[0][i];
        double level = buffer.frameLength ? MIN(1, sqrt(sum / buffer.frameLength) * 8) : 0;
        dispatch_async(dispatch_get_main_queue(), ^{ if (!held && !off) say(@{ @"level": @(round(level * 1000) / 1000) }); });
    }];
    tapped = YES;
    if (![engine startAndReturnError:nil]) give(@"noMic");
}
static void obey(NSString *word) {
    if ([word isEqual:@"next"]) { if (!held && !off) hear(); }
    else if ([word isEqual:@"hold"]) { held = YES; rest(); }
    else if ([word isEqual:@"off"]) { off = YES; rest(); [engine stop]; }
    else if ([word isEqual:@"on"]) {
        if (off) { off = NO; openEars(); }
        held = NO;
        hear();
    }
}
static void converse(void) {
    engine = [AVAudioEngine new];
    gate = [NSLock new];
    openEars();
    // Headphones that come or go change the format, and stop the engine.
    [NSNotificationCenter.defaultCenter addObserverForName:AVAudioEngineConfigurationChangeNotification object:engine queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
        if (off) return;
        openEars();
        if (!held) hear();
    }];
    static NSMutableData *typed;
    typed = [NSMutableData data];
    NSFileHandle *commands = NSFileHandle.fileHandleWithStandardInput;
    commands.readabilityHandler = ^(NSFileHandle *from) {
        NSData *data = from.availableData;
        // Without the app nobody may go on listening.
        if (!data.length) exit(0);
        dispatch_async(dispatch_get_main_queue(), ^{
            [typed appendData:data];
            NSString *text = [[NSString alloc] initWithData:typed encoding:NSUTF8StringEncoding] ?: @"";
            NSArray *lines = [text componentsSeparatedByString:@"\n"];
            [typed setData:[lines.lastObject dataUsingEncoding:NSUTF8StringEncoding]];
            for (NSUInteger i = 0; i + 1 < lines.count; i++) obey(lines[i]);
        });
    };
    say(@{ @"ready": @YES });
    hear();
}
int main(int argc, char **argv) {
    @autoreleasepool {
        BOOL lasting = argc==3 && !strcmp(argv[1],"--listen");
        if (argc!=2 && !lasting) return 1;
        if (!strcmp(argv[1],"--check")) return [SFSpeechRecognitionRequest instancesRespondToSelector:@selector(setRequiresOnDeviceRecognition:)]?0:1;
        NSString *lang=[NSString stringWithUTF8String:argv[argc-1]];
        SFSpeechRecognizer *recognizer=[[SFSpeechRecognizer alloc] initWithLocale:[NSLocale localeWithLocaleIdentifier:lang]];
        if(!recognizer.supportsOnDeviceRecognition) { if(lasting) give(@"language"); return 2; }
        [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
            if(status!=SFSpeechRecognizerAuthorizationStatusAuthorized) { if(lasting) give(@"denied"); exit(3); }
            [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL ok){
                if(!ok) { if(lasting) give(@"denied"); exit(4); }
                dispatch_async(dispatch_get_main_queue(), ^{
                    if(lasting) { ears=recognizer; return converse(); }
                    engine=[AVAudioEngine new];
                    AVAudioInputNode *input=engine.inputNode;
                    AVAudioFormat *format=[input outputFormatForBus:0];
                    if(!format.channelCount || !format.sampleRate)exit(5);
                    request=[SFSpeechAudioBufferRecognitionRequest new];
                    request.requiresOnDeviceRecognition=YES;
                    request.shouldReportPartialResults=YES;
                    if(!request.requiresOnDeviceRecognition)exit(6);
                    task=[recognizer recognitionTaskWithRequest:request resultHandler:^(SFSpeechRecognitionResult *result,NSError *err){
                        if(result)partial=result.bestTranscription.formattedString;
                        if(result.isFinal || err)finish();
                        NSString *last=partial;
                        after(2.0,^{if(last && [last isEqual:partial])finish();});
                    }];
                    [input installTapOnBus:0 bufferSize:1024 format:format block:^(AVAudioPCMBuffer *buffer,AVAudioTime *time){
                        [request appendAudioPCMBuffer:buffer];
                    }];
                    if(![engine startAndReturnError:nil])exit(7);
                    after(28,^{[engine stop];[request endAudio];after(2,^{finish();});});
                });
            }];
        }];
        dispatch_main();
    }
}
