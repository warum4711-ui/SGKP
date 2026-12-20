import base64,os
R='/home/claude/sgkp'
def b64(f,mt): return f'data:{mt};base64,'+base64.b64encode(open(f,'rb').read()).decode()
s=open(R+'/src/shell.html').read()
rep={'__CSS__':open(R+'/src/app.css').read(),
 '__XLSX__':open('/home/claude/vendor/xlsx-0.18.5/package/dist/xlsx.mini.min.js').read(),
 '__QR__':open('/home/claude/vendor/qrcode-generator-2.0.4/package/dist/qrcode.js').read(),
 '__LOGO__':b64(R+'/assets/logo.jpg','image/jpeg'),'__ICON__':b64(R+'/assets/appicon.png','image/png'),'__P1__':b64(R+'/assets/pistole_deck.jpg','image/jpeg'),
 '__P2__':b64(R+'/assets/pistole_urk.jpg','image/jpeg'),'__SIG__':b64(R+'/assets/unterschrift.jpg','image/jpeg'),
 '__APP__':open(R+'/src/app.js').read()}
for k in ['__CSS__','__XLSX__','__QR__','__APP__']: s=s.replace(k,rep[k].replace('</script','<\\/script'),1)
for k in ['__ICON__','__LOGO__','__P1__','__P2__','__SIG__']: s=s.replace(k,rep[k])
import glob, json
pages=[b64(f,'image/png' if f.endswith('.png') else 'image/jpeg') for f in sorted(glob.glob(R+'/rules/p-*.*'))]
rules='const RULES='+json.dumps({'title':'ÖSB-Regelwerk SGKP/FFWGK, 15. Änderung, gültig ab 01.01.2025','src':'https://www.zielsport.at/fileadmin/Verband/Regeln-Statuten/FFWGK-Regelwerk-Rev.15.pdf','pages':pages})+';'
s=s.replace('<script>const IMG=','<script>'+rules+'</script>\n<script>const IMG=',1)
os.makedirs(R+'/station',exist_ok=True)
open(R+'/station/index.html','w').write(s)
print(len(s))
