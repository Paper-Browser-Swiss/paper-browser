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
