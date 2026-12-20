# Baut app/ -> station/index.html (eine Datei mit allen Bildern und Bibliotheken)
import base64, os
R = os.path.dirname(os.path.abspath(__file__))
A = os.path.join(R, 'app')
def rd(*p): return open(os.path.join(A, *p), encoding='utf-8').read()
def b64(f): return ('data:image/png;base64,' if f.endswith('.png') else 'data:image/jpeg;base64,') + base64.b64encode(open(os.path.join(A, 'assets', f), 'rb').read()).decode()
s = rd('shell.html')
for k, v in [('__CSS__', rd('app.css')), ('__XLSX__', rd('vendor', 'xlsx.mini.min.js')), ('__QR__', rd('vendor', 'qrcode.js')), ('__APP__', rd('app.js'))]:
    s = s.replace(k, v.replace('</script', '<\\/script'), 1)
for k, f in [('__ICON__', 'appicon.png'), ('__VORST__', 'vorstand.jpg'), ('__LOGO__', 'logo.jpg'), ('__P1__', 'pistole_deck.jpg'), ('__P2__', 'pistole_urk.jpg'), ('__SIG__', 'unterschrift.jpg')]:
    s = s.replace(k, b64(f))
import glob, json
pages = [('data:image/png;base64,' if f.endswith('.png') else 'data:image/jpeg;base64,') + base64.b64encode(open(f,'rb').read()).decode() for f in sorted(glob.glob(os.path.join(R,'rules','p-*.*')))]
rules = 'const RULES=' + json.dumps({'title':'ÖSB-Regelwerk SGKP/FFWGK, 15. Änderung, gültig ab 01.01.2025','src':'https://www.zielsport.at/fileadmin/Verband/Regeln-Statuten/FFWGK-Regelwerk-Rev.15.pdf','pages':pages}) + ';'
s = s.replace('<script>const IMG=', '<script>' + rules + '</script>\n<script>const IMG=', 1)
open(os.path.join(R, 'station', 'index.html'), 'w', encoding='utf-8').write(s)
print('station/index.html', len(s))
