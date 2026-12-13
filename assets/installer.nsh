!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  Var PaperUpdateChoice
  Var PaperTitleChoice
  Var PaperSkipUpdates
  Var PaperSkipTitles
  Page custom PaperPrivacy PaperPrivacyLeave
!endif

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Function PaperPrivacy
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      IfFileExists "$APPDATA\Paper\settings.json" 0 +2
      Abort
      !insertmacro MUI_HEADER_TEXT "Privacy and installation" "Choose which optional requests Paper can make."
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        Quit
      ${EndIf}
      nsDialogs::CreateControl EDIT ${WS_VISIBLE}|${WS_CHILD}|${WS_VSCROLL}|${WS_TABSTOP}|${ES_MULTILINE}|${ES_AUTOVSCROLL} ${WS_EX_CLIENTEDGE} 0 0 100% 83u ""
      Pop $1
      InitPluginsDir
      File /oname=$PLUGINSDIR\Paper-privacy.txt "${BUILD_RESOURCES_DIR}\Paper-privacy.txt"
      FileOpen $2 "$PLUGINSDIR\Paper-privacy.txt" r
      loop:
        ClearErrors
        FileRead $2 $3
        IfErrors done
        SendMessage $1 ${EM_SETSEL} -1 -1
        SendMessage $1 ${EM_REPLACESEL} 0 "STR:$3"
        Goto loop
      done:
      FileClose $2
      SendMessage $1 ${EM_SETREADONLY} 1 0
      SendMessage $1 ${EM_SETSEL} 0 0
      SendMessage $1 ${EM_SCROLLCARET} 0 0
      ${NSD_CreateCheckbox} 0 89u 100% 14u "Install updates at startup and check hourly on GitHub"
      Pop $PaperUpdateChoice
      ${NSD_Check} $PaperUpdateChoice
      ${NSD_CreateCheckbox} 0 105u 100% 14u "Request original video titles from YouTube"
      Pop $PaperTitleChoice
      ${NSD_Check} $PaperTitleChoice
      ${NSD_CreateLabel} 0 125u 100% 15u "You can change these choices later in Paper Settings."
      Pop $0
      nsDialogs::Show
    FunctionEnd

    Function PaperPrivacyLeave
      ${NSD_GetState} $PaperUpdateChoice $PaperSkipUpdates
      ${NSD_GetState} $PaperTitleChoice $PaperSkipTitles
    FunctionEnd
  !endif
!macroend

!macro customInit
  ${if} ${isUpdated}
  ${andIf} ${isForceRun}
    Push $R0
    ${StdUtils.TestParameter} $R0 "paper-update-window"
    ${if} $R0 != "true"
      InitPluginsDir
      File /oname=$PLUGINSDIR\PaperUpdateWindow.exe "${BUILD_RESOURCES_DIR}\PaperUpdateWindow.exe"
      System::Call 'kernel32::GetCurrentProcessId() i.r0'
      Exec '"$PLUGINSDIR\PaperUpdateWindow.exe" legacy "$0" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "${VERSION}"'
    ${endif}
    Pop $R0
  ${endif}
!macroend

!macro customInstall
  ${IfNot} ${isUpdated}
  ${AndIfNot} ${FileExists} "$APPDATA\Paper\settings.json"
    ${StdUtils.TestParameter} $R0 "offline-options"
    ${If} $R0 == "true"
      StrCpy $PaperSkipUpdates 0
      StrCpy $PaperSkipTitles 0
    ${EndIf}
    ${If} $PaperSkipUpdates == 0
    ${OrIf} $PaperSkipTitles == 0
      CreateDirectory "$APPDATA\Paper"
      ClearErrors
      FileOpen $R0 "$APPDATA\Paper\install-options.txt" w
      ${If} $PaperSkipUpdates == 0
        FileWrite $R0 "no-updates$\n"
      ${EndIf}
      ${If} $PaperSkipTitles == 0
        FileWrite $R0 "no-titles$\n"
      ${EndIf}
      FileClose $R0
      ${If} ${Errors}
        MessageBox MB_ICONSTOP "Paper could not save your privacy choices." /SD IDOK
        Abort
      ${EndIf}
    ${EndIf}
  ${EndIf}
  WriteRegStr HKCU "Software\Classes\PaperHTML" "" "Paper web link"
  WriteRegStr HKCU "Software\Classes\PaperHTML" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\PaperHTML\DefaultIcon" "" '$INSTDIR\${APP_EXECUTABLE_FILENAME},0'
  WriteRegStr HKCU "Software\Classes\PaperHTML\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr HKCU "Software\Paper\Capabilities" "ApplicationName" "Paper"
  WriteRegStr HKCU "Software\Paper\Capabilities" "ApplicationDescription" "Paper web browser"
  WriteRegStr HKCU "Software\Paper\Capabilities\URLAssociations" "http" "PaperHTML"
  WriteRegStr HKCU "Software\Paper\Capabilities\URLAssociations" "https" "PaperHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "Paper" "Software\Paper\Capabilities"
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\RegisteredApplications" "Paper"
  DeleteRegKey HKCU "Software\Paper\Capabilities"
  DeleteRegKey HKCU "Software\Classes\PaperHTML"
!macroend
