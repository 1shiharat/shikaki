; The builder keeps a copy of the whole installer for an updater that this app does not use.
; It would stay behind even after the app is removed.
!macro dropCopy
  Delete "$LOCALAPPDATA\shikaki-updater\installer.exe"
  RMDir "$LOCALAPPDATA\shikaki-updater"
!macroend

; Opens invitations to an organization, for the person who installs the app and nobody else.
; What a link leads to is shown before anything is joined.
!macro customInstall
  !insertmacro dropCopy
  WriteRegStr HKEY_CURRENT_USER "Software\Classes\shikaki" "" "URL:Shikaki invitation"
  WriteRegStr HKEY_CURRENT_USER "Software\Classes\shikaki" "URL Protocol" ""
  WriteRegStr HKEY_CURRENT_USER "Software\Classes\shikaki\DefaultIcon" "" '"$appExe",0'
  ; After the two dashes nothing counts as an option, whatever a link holds.
  WriteRegStr HKEY_CURRENT_USER "Software\Classes\shikaki\shell\open\command" "" '"$appExe" -- "%1"'
!macroend

!macro customUnInstall
  !insertmacro dropCopy
  ; An update removes the version before. The new one registers the same again.
  ${ifNot} ${isUpdated}
    Push $0
    ReadRegStr $0 HKEY_CURRENT_USER "Software\Classes\shikaki\shell\open\command" ""
    ; Another app may have taken these links over. Then they stay with that app.
    ${if} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
      DeleteRegKey HKEY_CURRENT_USER "Software\Classes\shikaki"
    ${endif}
    Pop $0
  ${endif}
!macroend
