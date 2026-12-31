; The usual check closes running copies by force, which would stop agents in the middle of their work. This one only waits, or asks.
!macro customCheckAppRunning
  StrCpy $R1 0
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $R0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
    ${IfNot} ${Errors}
      FileClose $R0
      ${ExitDo}
    ${EndIf}
    IntOp $R1 $R1 + 1
    ${If} $R1 > 40
      ${If} ${Silent}
        Quit
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "${PRODUCT_NAME} is open. Close it, then choose Retry." IDRETRY +2
      Quit
    ${EndIf}
    ${If} $R1 > 40
      StrCpy $R1 36
    ${EndIf}
    Sleep 500
  ${Loop}
!macroend

; electron-builder's own words for these are stiff, and do not say what happens to the games. The last text set for a name counts, and this macro is the place that surely comes after its own.
!macro customHeader
  !pragma warning disable 6030
  LangString areYouSureToUninstall 1033 "Uninstall ${PRODUCT_NAME}?$\r$\n$\r$\nYour games, library and settings stay on this PC, in the Brick Foreman folder inside your user folder.$\r$\n$\r$\nIt takes a few seconds, and no window shows while it runs."
  LangString appRunning 1033 "${PRODUCT_NAME} is open.$\r$\n$\r$\nClick OK to close it. If it stays open, close it yourself."
  LangString appCannotBeClosed 1033 "${PRODUCT_NAME} is still open.$\r$\n$\r$\nClose it, then choose Retry."
  LangString installing 1033 "Installing ${PRODUCT_NAME}..."
  LangString appClosing 1033 "Closing ${PRODUCT_NAME}..."
  LangString decompressionFailed 1033 "Some files could not be unpacked. Download the installer again and run it once more."
  LangString uninstallFailed 1033 "The old version could not be removed. Restart your PC, then run the installer again."
  !pragma warning default 6030
!macroend
