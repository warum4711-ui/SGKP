@echo off
chcp 65001 >nul
title SGKP einrichten
set "SCR=%USERPROFILE%\Desktop\Steel_Bewerbe\SW\Steel_RWE_1.0.22_komplett\Steel_RWE_1.0.22\Tablet_per_USB\scrcpy-win64-v5.1"
if exist "%~dp0scrcpy-win64-v5.1\adb.exe" set "SCR=%~dp0scrcpy-win64-v5.1"
echo === Desktop-Verknuepfung SGKP anlegen ===
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\SGKP.lnk'); $s.TargetPath='%~dp0SGKP.exe'; $s.WorkingDirectory='%~dp0'; $s.IconLocation='%~dp0SGKP.ico,0'; $s.Description='SGKP - SSV Kellerberg'; $s.Save()"
if not exist "%SCR%\adb.exe" (
  echo adb/scrcpy nicht gefunden: %SCR%
  pause
  exit /b
)
cd /d "%SCR%"
echo === Tablet suchen (USB-Debugging muss an sein) ===
adb wait-for-device
adb devices -l
echo === App SGKP installieren ===
adb install -r "%~dp0SGKP.apk"
adb shell monkey -p at.ssvk.sgkp -c android.intent.category.LAUNCHER 1
echo === Bildschirm spiegeln ===
tasklist /FI "IMAGENAME eq scrcpy.exe" | find /I "scrcpy.exe" >nul || start "" scrcpy.exe --stay-awake --window-title "Fire Tablet"
echo Fertig. Dieses Fenster kann offen bleiben.
timeout /t 10
