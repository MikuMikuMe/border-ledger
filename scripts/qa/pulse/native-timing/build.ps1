param([Parameter(Mandatory)][string]$OutDir)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
if ([IO.Path]::GetFullPath($OutDir) -notmatch '^D:\\Temp\\pulse6-w11-timing\\[a-zA-Z0-9-]+$') {throw 'Expected a fresh timing build directory'}
$dest=(New-Item -ItemType Directory -Path $OutDir).FullName
$env:TEMP=$env:TMP=$env:TMPDIR=$dest
$env:JAVA_HOME='D:/Android-Studio/rabbit-2/jbr'
$env:ANDROID_HOME='D:/Android-Studio/Install-SDK'
$env:ANDROID_USER_HOME='D:/Android/user-home'
$env:JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=$dest -XX:ActiveProcessorCount=2 -Xmx384m"
$sdk="$env:ANDROID_HOME/platforms/android-36/android.jar"
$tools="$env:ANDROID_HOME/build-tools/36.0.0"
$classes=(New-Item -ItemType Directory "$dest/classes").FullName
$java=(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.java').FullName
& "$env:JAVA_HOME/bin/javac.exe" -encoding UTF-8 --release 17 -classpath $sdk -d $classes @java
$compiled=(Get-ChildItem -LiteralPath $classes -Filter '*.class' -Recurse).FullName
& "$tools/d8.bat" --min-api 36 --lib $sdk --output $dest @compiled
& "$tools/aapt2.exe" link -I $sdk --manifest "$PSScriptRoot/AndroidManifest.xml" -o "$dest/test.apk"
& "$env:JAVA_HOME/bin/jar.exe" uf "$dest/test.apk" -C $dest classes.dex
& "$tools/zipalign.exe" 4 "$dest/test.apk" "$dest/aligned.apk"
& "$tools/apksigner.bat" sign --ks D:/Android/ux-everyday-debug.jks --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out "$dest/timing.apk" "$dest/aligned.apk"
& "$tools/apksigner.bat" verify --print-certs "$dest/timing.apk"
& "$tools/aapt2.exe" dump permissions "$dest/timing.apk"
Get-FileHash "$dest/timing.apk" | Select-Object Path,Hash | ConvertTo-Json | Set-Content "$dest/apk.json"
Get-Content "$dest/apk.json"
