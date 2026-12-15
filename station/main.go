// SGKP-Station – stellt die SGKP-Auswertung im WLAN bereit und gleicht die Geräte ab.
package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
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
	Seq     int64           `json:"seq"`
	Recs    map[string]Rec  `json:"recs"`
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
