; The desktop shortcut is chosen on the finish page. Silent installs still
; write it unless the installer receives --no-desktop-shortcut.
; The uninstaller includes this file in a separate makensis pass, so installer
; variables and functions stay guarded by BUILD_UNINSTALLER.
; Updates wait for the running app to exit before replacing its files.
!define OCTOP_UPDATE_GRACE_SECONDS 300

!ifndef BUILD_UNINSTALLER
Var OctopDesktopLabel
!include WinMessages.nsh
!endif

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    ShowInstDetails hide

    Function octopAppFilesCopied
      !insertmacro octopDetailsOn
      IntCmp $LANGUAGE 2052 octop_files_zh octop_files_en octop_files_en
octop_files_zh:
      DetailPrint "应用程序文件已写入。"
      Goto octop_files_done
octop_files_en:
      DetailPrint "Application files copied."
octop_files_done:
    FunctionEnd

  Function octopShowGraceProgress
    Exch $0
    Push $1
    Push $2
    Push $3
    Push $4
    IntCmp $0 1 octop_grace_intro octop_grace_tick octop_grace_tick
octop_grace_intro:
    !insertmacro octopDetailsOn
    IntCmp $LANGUAGE 2052 octop_grace_zh octop_grace_en octop_grace_en
octop_grace_zh:
    DetailPrint "正在等待 ${PRODUCT_NAME} 退出…"
    Goto octop_grace_intro_done
octop_grace_en:
    DetailPrint "Waiting for ${PRODUCT_NAME} to quit…"
octop_grace_intro_done:
    IfSilent octop_grace_tick octop_grace_textonly
octop_grace_textonly:
    SetDetailsPrint textonly
octop_grace_tick:
    IntCmp $LANGUAGE 2052 octop_grace_tick_zh octop_grace_tick_en octop_grace_tick_en
octop_grace_tick_zh:
    DetailPrint "正在等待 ${PRODUCT_NAME} 退出…（$0/${OCTOP_UPDATE_GRACE_SECONDS}）"
    Goto octop_grace_bar
octop_grace_tick_en:
    DetailPrint "Waiting for ${PRODUCT_NAME} to quit… ($0/${OCTOP_UPDATE_GRACE_SECONDS})"
octop_grace_bar:
    IfSilent octop_grace_done octop_grace_paint
octop_grace_paint:
    FindWindow $2 "#32770" "" $HWNDPARENT
    GetDlgItem $2 $2 1004
    IntCmp $2 0 octop_grace_done octop_grace_range octop_grace_range
octop_grace_range:
    System::Call 'user32::SendMessage(p r2, i ${PBM_GETRANGE}, i 0, p 0) i .r3'
    IntCmp $3 0 octop_grace_done octop_grace_pos octop_grace_pos
octop_grace_pos:
    IntOp $4 $0 * 100
    IntOp $4 $4 / ${OCTOP_UPDATE_GRACE_SECONDS}
    IntOp $4 $4 * $3
    IntOp $4 $4 / 100
    SendMessage $2 ${PBM_SETPOS} $4 0
octop_grace_done:
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd
  !endif
!macroend

!macro octopDetailsOn
  ${IfNot} ${Silent}
    ; installSection sets this to none, which drops DetailPrint entirely.
    ; textonly only updates the status line above the progress bar, so the
    ; details list stays empty. both fills that list and the status line.
    ; Installer steps can now update the details list when needed.
    SetDetailsPrint both
  ${EndIf}
!macroend

; Do not define customFiles_<arch>. electron-builder owns that macro.

!macro octopWriteDesktopLink
  CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

; Finish page: keep "run" and add the desktop-shortcut checkbox.
; Fresh installs start checked. Updates start unchecked so a removed
; shortcut is not put back unless the user asks.
!macro customFinishPage
  !define MUI_PAGE_CUSTOMFUNCTION_PRE octopFinishPre
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW octopFinishShow
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION StartApp
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "$OctopDesktopLabel"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION octopCreateDesktopShortcut
  !insertmacro MUI_PAGE_FINISH

  Function octopFinishPre
    IntCmp $LANGUAGE 2052 octop_fin_zh octop_fin_en octop_fin_en
octop_fin_zh:
    StrCpy $OctopDesktopLabel "创建桌面快捷方式"
    Goto octop_fin_pre_end
octop_fin_en:
    StrCpy $OctopDesktopLabel "Create a desktop shortcut"
octop_fin_pre_end:
  FunctionEnd

  Function octopFinishShow
    ${IfNot} ${isUpdated}
      ${NSD_Check} $mui.FinishPage.ShowReadme
    ${EndIf}
  FunctionEnd

  Function StartApp
    ${If} ${isUpdated}
      StrCpy $1 "--updated"
    ${Else}
      StrCpy $1 ""
    ${EndIf}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function octopCreateDesktopShortcut
    !insertmacro octopWriteDesktopLink
  FunctionEnd
!macroend

; Same rule as DeepSeek Harness customCheckAppRunning: match this install's
; executable, not another Octop.exe. An update waits OCTOP_UPDATE_GRACE_SECONDS
; for the shell to leave the tray and shows that wait on the progress page.
; Otherwise stop and ask the user to quit. Never taskkill.
!macro customCheckAppRunning
  Push $0
  Push $1
  Push $2
  StrCpy $0 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${IfNot} ${FileExists} "$0"
    StrCpy $0 "$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
  ${EndIf}
  System::Call 'Kernel32::SetEnvironmentVariable(t "OCTOP_INSTALL_EXE", t "$INSTDIR\${APP_EXECUTABLE_FILENAME}")'
  StrCpy $1 0
octop_run_probe:
  nsExec::Exec `"$0" -NoProfile -NonInteractive -Command "try { $$e = [IO.Path]::GetFullPath([Environment]::GetEnvironmentVariable('OCTOP_INSTALL_EXE')); $$hit = $$false; Get-CimInstance Win32_Process | ForEach-Object { if ($$_.ExecutablePath) { try { if ([string]::Equals([IO.Path]::GetFullPath($$_.ExecutablePath), $$e, 'OrdinalIgnoreCase')) { $$hit = $$true } } catch {} } }; if ($$hit) { exit 0 } else { exit 1 } } catch { exit 2 }"`
  Pop $2
  IntCmp $2 0 octop_run_alive
  IntCmp $2 1 octop_run_free octop_run_bad octop_run_bad
octop_run_alive:
  ${If} ${isUpdated}
    IntCmp $1 ${OCTOP_UPDATE_GRACE_SECONDS} octop_run_busy octop_run_wait octop_run_busy
octop_run_wait:
    IntOp $1 $1 + 1
    !ifndef BUILD_UNINSTALLER
      Push $1
      Call octopShowGraceProgress
    !endif
    Sleep 1000
    Goto octop_run_probe
  ${EndIf}
octop_run_busy:
  IntCmp $LANGUAGE 2052 octop_run_zh octop_run_en octop_run_en
octop_run_zh:
  MessageBox MB_OK|MB_ICONINFORMATION "${PRODUCT_NAME} 正在运行，请先在系统托盘中退出应用后重试。" /SD IDOK
  Goto octop_run_quit
octop_run_en:
  MessageBox MB_OK|MB_ICONINFORMATION "${PRODUCT_NAME} is running. Quit it from the system tray and try again." /SD IDOK
octop_run_quit:
  SetErrorLevel 2
  Quit
octop_run_bad:
  IntCmp $LANGUAGE 2052 octop_run_bad_zh octop_run_bad_en octop_run_bad_en
octop_run_bad_zh:
  MessageBox MB_OK|MB_ICONEXCLAMATION "无法确认 ${PRODUCT_NAME} 是否仍在运行，请退出应用后重试。" /SD IDOK
  Goto octop_run_quit
octop_run_bad_en:
  MessageBox MB_OK|MB_ICONEXCLAMATION "Could not check whether ${PRODUCT_NAME} is still running. Quit it and try again." /SD IDOK
  Goto octop_run_quit
octop_run_free:
  !insertmacro octopDetailsOn
  IntCmp $LANGUAGE 2052 octop_run_log_zh octop_run_log_en octop_run_log_en
octop_run_log_zh:
  DetailPrint "正在安装应用程序文件…"
  Goto octop_run_log_done
octop_run_log_en:
  DetailPrint "Installing application files…"
octop_run_log_done:
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro customInstall
  !insertmacro octopDetailsOn
  Call octopAppFilesCopied
  ${If} ${Silent}
  ${AndIfNot} ${isNoDesktopShortcut}
  ${AndIf} $keepShortcuts == "false"
    !insertmacro octopWriteDesktopLink
  ${EndIf}
!macroend


!macro customUnInstall
  IfFileExists "$newDesktopLink" 0 octop_un_old_link
    WinShell::UninstShortcut "$newDesktopLink"
    Delete "$newDesktopLink"
octop_un_old_link:
  IfFileExists "$oldDesktopLink" 0 octop_un_done
    WinShell::UninstShortcut "$oldDesktopLink"
    Delete "$oldDesktopLink"
octop_un_done:
!macroend
