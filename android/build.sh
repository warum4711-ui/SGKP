set -e
cd "$(dirname "$0")"
AJ=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf out && mkdir -p out/classes out/apk out/gen
mkdir -p assets && cp ../station/index.html assets/index.html
aapt package -f -m -J out/gen -M AndroidManifest.xml -S res -A assets -I $AJ -F out/apk/unsigned.apk 2>&1 || { mkdir -p out/gen; aapt package -f -m -J out/gen -M AndroidManifest.xml -S res -A assets -I $AJ -F out/apk/unsigned.apk; }
javac -nowarn --release 8 -cp $AJ -d out/classes $(find src out/gen -name '*.java') 2>&1 | grep -v "JAVA_TOOL\|_JAVA_OPTIONS\|warning" || true
dalvik-exchange --dex --output=out/classes.dex out/classes 2>&1 | grep -v "Picked up" || true
cd out && cp apk/unsigned.apk apk/u2.apk && zip -q -j apk/u2.apk classes.dex && cd ..
[ -f sgkp.keystore ] || keytool -genkeypair -keystore sgkp.keystore -storepass sgkp-kellerberg -keypass sgkp-kellerberg -alias sgkp -keyalg RSA -keysize 2048 -validity 20000 -dname "CN=SSV Kellerberg SGKP, O=SSVK, C=AT" 2>&1 | grep -v "Picked up"
zipalign -f 4 out/apk/u2.apk out/apk/aligned.apk
apksigner sign --ks sgkp.keystore --ks-pass pass:sgkp-kellerberg --key-pass pass:sgkp-kellerberg --out out/SGKP.apk out/apk/aligned.apk 2>&1 | grep -v "Picked up" || true
apksigner verify -v out/SGKP.apk 2>&1 | grep -v "Picked up" | head -4
ls -la out/SGKP.apk
