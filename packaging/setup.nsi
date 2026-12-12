Unicode true
Name "LOL Browser"
OutFile "..\dist\release\LOL-Browser-${VERSION}-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\LOL Browser"
RequestExecutionLevel user
Icon "icon.ico"
UninstallIcon "icon.ico"
SetCompressor /SOLID zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "LOL Browser"
VIAddVersionKey "FileDescription" "LOL Browser Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "LOL Browser contributors (MIT)"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

!define ENTRY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LOLBrowser"
Section
  SetOutPath "$INSTDIR"
  File /r "..\dist\win\*"
  ExecWait '"$SYSDIR\icacls.exe" "$INSTDIR" /grant "*S-1-15-2-2:(OI)(CI)(RX)"' $0
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\LOL Browser.lnk" "$INSTDIR\LOL Browser.exe" "" "$INSTDIR\icon.ico"
  CreateShortcut "$DESKTOP\LOL Browser.lnk" "$INSTDIR\LOL Browser.exe" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${ENTRY}" "DisplayName" "LOL Browser"
  WriteRegStr HKCU "${ENTRY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${ENTRY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${ENTRY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  Delete "$SMPROGRAMS\LOL Browser.lnk"
  Delete "$DESKTOP\LOL Browser.lnk"
  DeleteRegKey HKCU "${ENTRY}"
  !include "${UNINSTALL_MANIFEST}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
