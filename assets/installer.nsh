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
