// SGKP-Station – stellt die SGKP-Auswertung im WLAN bereit und gleicht die Geräte ab.
package main

import (
	"bytes"
	"crypto/tls"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/smtp"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed index.html
var indexHTML []byte

const port = 8160

type Rec = map[string]any

type store struct {
	mu      sync.Mutex
	Seq     int64            `json:"seq"`
	Recs    map[string]Rec   `json:"recs"`
	SeqOf   map[string]int64 `json:"seqOf"`
	devices map[string]devInfo
	dirty   bool
}

type devInfo struct {
	Dev  string `json:"dev"`
	Name string `json:"name"`
	T    int64  `json:"t"`
}

var (
	st      = &store{Recs: map[string]Rec{}, SeqOf: map[string]int64{}, devices: map[string]devInfo{}}
	dataDir string
	urls    []string
)

func num(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case int64:
		return float64(x)
	}
	return 0
}
func str(v any) string { s, _ := v.(string); return s }

// neuer gewinnt: u (Zeitstempel), bei Gleichstand Geräte-ID
func newer(a, b Rec) bool {
	if num(a["u"]) != num(b["u"]) {
		return num(a["u"]) > num(b["u"])
	}
	return str(a["dev"]) > str(b["dev"])
}

func load() {
	b, err := os.ReadFile(filepath.Join(dataDir, "daten.json"))
	if err != nil {
		return
	}
	var x struct {
		Seq   int64            `json:"seq"`
		Recs  map[string]Rec   `json:"recs"`
		SeqOf map[string]int64 `json:"seqOf"`
	}
	if json.Unmarshal(b, &x) == nil && x.Recs != nil {
		st.Seq, st.Recs, st.SeqOf = x.Seq, x.Recs, x.SeqOf
		if st.SeqOf == nil {
			st.SeqOf = map[string]int64{}
		}
	}
}

func save() {
	st.mu.Lock()
	if !st.dirty {
		st.mu.Unlock()
		return
	}
	b, _ := json.Marshal(map[string]any{"seq": st.Seq, "recs": st.Recs, "seqOf": st.SeqOf})
	st.dirty = false
	st.mu.Unlock()
	tmp := filepath.Join(dataDir, "daten.json.tmp")
	if os.WriteFile(tmp, b, 0644) == nil {
		os.Rename(tmp, filepath.Join(dataDir, "daten.json"))
	}
	// stündliche Sicherung
	bk := filepath.Join(dataDir, "Sicherung", "daten_"+time.Now().Format("2006-01-02_15")+"h.json")
	if _, err := os.Stat(bk); err != nil {
		os.MkdirAll(filepath.Dir(bk), 0755)
		os.WriteFile(bk, b, 0644)
	}
}

func cors(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.Header().Set("Cache-Control", "no-store")
}

func info() map[string]any {
	devs := []devInfo{}
	cut := time.Now().Add(-30 * time.Minute).UnixMilli()
	for _, d := range st.devices {
		if d.T > cut {
			devs = append(devs, d)
		}
	}
	sort.Slice(devs, func(i, j int) bool { return devs[i].T > devs[j].T })
	return map[string]any{"app": "sgkp-station", "urls": urls, "devices": devs, "records": len(st.Recs)}
}

func handleSync(w http.ResponseWriter, r *http.Request) {
	cors(w)
	if r.Method == http.MethodOptions {
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 64<<20))
	if err != nil {
		http.Error(w, err.Error(), 400)
		return
	}
	var req struct {
		Dev     string `json:"dev"`
		Name    string `json:"name"`
		Since   int64  `json:"since"`
		Records []Rec  `json:"records"`
	}
	if err := json.Unmarshal(body, &req); err != nil {
		http.Error(w, err.Error(), 400)
		return
	}
	st.mu.Lock()
	for _, rec := range req.Records {
		id := str(rec["id"])
		if id == "" {
			continue
		}
		if old, ok := st.Recs[id]; !ok || newer(rec, old) {
			st.Seq++
			st.Recs[id] = rec
			st.SeqOf[id] = st.Seq
			st.dirty = true
		}
	}
	since := req.Since
	if since > st.Seq { // Station neu aufgesetzt: alles schicken
		since = 0
	}
	out := []Rec{}
	for id, s := range st.SeqOf {
		if s > since {
			out = append(out, st.Recs[id])
		}
	}
	if req.Dev != "" {
		st.devices[req.Dev] = devInfo{req.Dev, req.Name, time.Now().UnixMilli()}
	}
	resp := map[string]any{"seq": st.Seq, "records": out, "info": info()}
	st.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
	if len(req.Records) > 0 {
		go save()
	}
}

func localURLs() []string {
	var res []string
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		n := strings.ToLower(i.Name)
		if strings.Contains(n, "vmware") || strings.Contains(n, "virtualbox") || strings.Contains(n, "vethernet") || strings.Contains(n, "docker") {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if ipn, ok := a.(*net.IPNet); ok {
				if ip4 := ipn.IP.To4(); ip4 != nil && !ip4.IsLinkLocalUnicast() {
					res = append(res, fmt.Sprintf("http://%s:%d", ip4.String(), port))
				}
			}
		}
	}
	return res
}

func openBrowser(u string) {
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	case "darwin":
		exec.Command("open", u).Start()
	default:
		exec.Command("xdg-open", u).Start()
	}
}

// ---------- Mailversand ----------
type mailCfg struct {
	Host     string `json:"host"`
	Port     int    `json:"port"`
	User     string `json:"user"`
	Pass     string `json:"pass,omitempty"`
	From     string `json:"from"`
	FromName string `json:"fromName"`
	Sec      string `json:"sec"` // "ssl" (465) oder "starttls" (587)
}

var mailMu sync.Mutex

func loadMail() mailCfg {
	var c mailCfg
	b, err := os.ReadFile(filepath.Join(dataDir, "mail.json"))
	if err == nil {
		json.Unmarshal(b, &c)
	}
	return c
}

func wrap76(s string) string {
	var b strings.Builder
	for len(s) > 76 {
		b.WriteString(s[:76] + "\r\n")
		s = s[76:]
	}
	b.WriteString(s)
	return b.String()
}

func sendMail(c mailCfg, to, subject, html, text string) error {
	if c.Host == "" || c.From == "" {
		return fmt.Errorf("Mailserver ist nicht eingerichtet")
	}
	if c.Port == 0 {
		c.Port = 587
	}
	addr := c.Host + ":" + strconv.Itoa(c.Port)
	boundary := fmt.Sprintf("sgkp%d", time.Now().UnixNano())
	from := c.From
	if c.FromName != "" {
		from = mime.QEncoding.Encode("utf-8", c.FromName) + " <" + c.From + ">"
	}
	var m bytes.Buffer
	m.WriteString("From: " + from + "\r\n")
	m.WriteString("To: " + to + "\r\n")
	m.WriteString("Subject: " + mime.QEncoding.Encode("utf-8", subject) + "\r\n")
	m.WriteString("Date: " + time.Now().Format(time.RFC1123Z) + "\r\n")
	m.WriteString(fmt.Sprintf("Message-ID: <%d.sgkp@%s>\r\n", time.Now().UnixNano(), c.Host))
	m.WriteString("MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n\r\n")
	m.WriteString("--" + boundary + "\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")
	m.WriteString(wrap76(base64.StdEncoding.EncodeToString([]byte(text))) + "\r\n")
	m.WriteString("--" + boundary + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")
	m.WriteString(wrap76(base64.StdEncoding.EncodeToString([]byte(html))) + "\r\n")
	m.WriteString("--" + boundary + "--\r\n")

	tcfg := &tls.Config{ServerName: c.Host}
	d := &net.Dialer{Timeout: 20 * time.Second}
	var cl *smtp.Client
	if c.Sec == "ssl" || c.Port == 465 {
		conn, err := tls.DialWithDialer(d, "tcp", addr, tcfg)
		if err != nil {
			return err
		}
		cl, err = smtp.NewClient(conn, c.Host)
		if err != nil {
			return err
		}
	} else {
		conn, err := d.Dial("tcp", addr)
		if err != nil {
			return err
		}
		cl, err = smtp.NewClient(conn, c.Host)
		if err != nil {
			return err
		}
		if ok, _ := cl.Extension("STARTTLS"); ok {
			if err := cl.StartTLS(tcfg); err != nil {
				return err
			}
		}
	}
	defer cl.Close()
	if c.User != "" {
		if err := cl.Auth(smtp.PlainAuth("", c.User, c.Pass, c.Host)); err != nil {
			return err
		}
	}
	if err := cl.Mail(c.From); err != nil {
		return err
	}
	if err := cl.Rcpt(to); err != nil {
		return err
	}
	w, err := cl.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(m.Bytes()); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return cl.Quit()
}

func main() {
	exe, _ := os.Executable()
	dataDir = filepath.Join(filepath.Dir(exe), "SGKP-Daten")
	if len(os.Args) > 1 {
		dataDir = os.Args[1]
	}
	os.MkdirAll(dataDir, 0755)
	load()
	urls = localURLs()

	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && r.URL.Path != "/index.html" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Write(indexHTML)
	})
	mux.HandleFunc("/SGKP.apk", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/vnd.android.package-archive")
		http.ServeFile(w, r, filepath.Join(filepath.Dir(exe), "SGKP.apk"))
	})
	mux.HandleFunc("/api/ping", func(w http.ResponseWriter, r *http.Request) {
		cors(w)
		st.mu.Lock()
		b, _ := json.Marshal(info())
		st.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})
	mux.HandleFunc("/api/sync", handleSync)
	mux.HandleFunc("/api/mailconfig", func(w http.ResponseWriter, r *http.Request) {
		cors(w)
		if r.Method == http.MethodOptions {
			return
		}
		mailMu.Lock()
		defer mailMu.Unlock()
		c := loadMail()
		if r.Method == http.MethodPost {
			var n mailCfg
			if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&n); err != nil {
				http.Error(w, err.Error(), 400)
				return
			}
			if n.Pass == "" {
				n.Pass = c.Pass
			}
			b, _ := json.MarshalIndent(n, "", " ")
			os.WriteFile(filepath.Join(dataDir, "mail.json"), b, 0600)
			c = n
		}
		has := c.Pass != ""
		c.Pass = ""
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"cfg": c, "hasPass": has})
	})
	mux.HandleFunc("/api/mail", func(w http.ResponseWriter, r *http.Request) {
		cors(w)
		if r.Method == http.MethodOptions {
			return
		}
		var q struct {
			To      string `json:"to"`
			Subject string `json:"subject"`
			HTML    string `json:"html"`
			Text    string `json:"text"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&q); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		if !strings.Contains(q.To, "@") || strings.ContainsAny(q.To, "\r\n,;") {
			http.Error(w, "ungültige Adresse", 400)
			return
		}
		mailMu.Lock()
		c := loadMail()
		mailMu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if err := sendMail(c, strings.TrimSpace(q.To), q.Subject, q.HTML, q.Text); err != nil {
			json.NewEncoder(w).Encode(map[string]any{"ok": false, "error": err.Error()})
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": true})
	})
	mux.HandleFunc("/api/export", func(w http.ResponseWriter, r *http.Request) {
		cors(w)
		st.mu.Lock()
		b, _ := json.MarshalIndent(map[string]any{"app": "sgkp", "recs": st.Recs}, "", " ")
		st.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Disposition", "attachment; filename=SGKP-Daten.json")
		w.Write(b)
	})

	go func() {
		for range time.Tick(20 * time.Second) {
			save()
		}
	}()

	ln, err := net.Listen("tcp", fmt.Sprintf(":%d", port))
	if err != nil {
		fmt.Println("FEHLER: Port", port, "ist belegt – läuft die Station schon?")
		fmt.Println(err)
		time.Sleep(15 * time.Second)
		os.Exit(1)
	}
	fmt.Println("==============================================")
	fmt.Println("  SGKP – SSV Kellerberg (Station)")
	fmt.Println("==============================================")
	fmt.Println("Daten:", dataDir)
	fmt.Println()
	fmt.Println("Tablets und Handys (im selben WLAN) öffnen:")
	for _, u := range urls {
		fmt.Println("   ", u)
	}
	fmt.Println()
	fmt.Println("Dieses Fenster während des Bewerbs OFFEN lassen.")
	fmt.Println("Zum Beenden das Fenster schließen.")
	go openBrowser(fmt.Sprintf("http://localhost:%d", port))
	if err := http.Serve(ln, mux); err != nil {
		fmt.Println(err)
	}
}
