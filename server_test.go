package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type client struct {
	t   *testing.T
	url string
	c   *http.Client
}

func newTestServer(t *testing.T, signup bool) (*httptest.Server, string) {
	t.Helper()
	defaultIter = 1000 // keep the tests fast; real accounts use the full count
	dir := t.TempDir()
	s, err := newServer(config{Data: dir, Signup: signup, Secure: "never"})
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(s.routes())
	t.Cleanup(ts.Close)
	return ts, dir
}

func newClient(t *testing.T, ts *httptest.Server) *client {
	j, _ := cookiejar.New(nil)
	return &client{t, ts.URL, &http.Client{Jar: j, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}

func (c *client) do(method, path, body string, header bool) (int, string) {
	c.t.Helper()
	req, _ := http.NewRequest(method, c.url+path, strings.NewReader(body))
	if header {
		req.Header.Set("X-OpenSchem", "1")
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.c.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b)
}

func (c *client) req(method, path string, body any) (int, map[string]any) {
	c.t.Helper()
	s := ""
	if body != nil {
		b, _ := json.Marshal(body)
		s = string(b)
	}
	code, out := c.do(method, path, s, true)
	var m map[string]any
	json.Unmarshal([]byte(out), &m)
	return code, m
}

func (c *client) signup(name string) string {
	c.t.Helper()
	code, m := c.req("POST", "/api/signup", map[string]string{"name": name, "password": "password123"})
	if code != 200 {
		c.t.Fatalf("signup %s: %d %v", name, code, m)
	}
	return m["id"].(string)
}

func expect(t *testing.T, got, want int, what string) {
	t.Helper()
	if got != want {
		t.Fatalf("%s: got %d, want %d", what, got, want)
	}
}

func TestPagesNeedSignIn(t *testing.T) {
	ts, _ := newTestServer(t, true)
	a := newClient(t, ts)
	code, _ := a.do("GET", "/", "", false)
	expect(t, code, 303, "app page while signed out")
	code, _ = a.do("GET", "/api/projects", "", false)
	expect(t, code, 401, "api while signed out")
	code, _ = a.do("GET", "/login", "", false)
	expect(t, code, 200, "sign-in page")
	a.signup("devon")
	code, body := a.do("GET", "/", "", false)
	expect(t, code, 200, "app page signed in")
	if !strings.Contains(body, `window.OS_SERVER={"user":{"id":`) || !strings.Contains(body, "function start()") {
		t.Fatal("app page is missing the server settings or the scripts")
	}
	code, _ = a.do("GET", "/login", "", false)
	expect(t, code, 303, "sign-in page while signed in")
}

func TestServiceWorkerIsServedWithoutCachingItsScript(t *testing.T) {
	ts, _ := newTestServer(t, true)
	c := newClient(t, ts)
	code, body := c.do("GET", "/sw.js", "", false)
	expect(t, code, http.StatusOK, "service worker script")
	if !strings.Contains(body, "openschem-app-shell-v1") || !strings.Contains(body, "OpenSchem is unavailable offline") {
		t.Fatal("service worker script is missing offline app-shell handling")
	}
	res, err := c.c.Get(ts.URL + "/sw.js")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if got := res.Header.Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("service worker cache policy: got %q, want no-cache", got)
	}
	if got := res.Header.Get("Content-Type"); !strings.HasPrefix(got, "application/javascript") {
		t.Fatalf("service worker content type: got %q", got)
	}
}

func TestAccounts(t *testing.T) {
	ts, _ := newTestServer(t, true)
	a := newClient(t, ts)
	a.signup("devon")
	b := newClient(t, ts)
	code, _ := b.req("POST", "/api/signup", map[string]string{"name": "DEVON", "password": "password123"})
	expect(t, code, 409, "duplicate name, any case")
	code, _ = b.req("POST", "/api/signup", map[string]string{"name": "x", "password": "password123"})
	expect(t, code, 400, "short name")
	code, _ = b.req("POST", "/api/signup", map[string]string{"name": "alex", "password": "short"})
	expect(t, code, 400, "short password")
	code, _ = b.req("POST", "/api/login", map[string]string{"name": "devon", "password": "wrong-password"})
	expect(t, code, 401, "wrong password")
	code, _ = b.req("POST", "/api/login", map[string]string{"name": "Devon", "password": "password123"})
	expect(t, code, 200, "sign in, any case")
	code, _ = b.req("POST", "/api/logout", nil)
	expect(t, code, 200, "sign out")
	code, _ = b.req("GET", "/api/me", nil)
	expect(t, code, 401, "signed out after logout")

	// changing the password ends other sessions
	c := newClient(t, ts)
	c.req("POST", "/api/login", map[string]string{"name": "devon", "password": "password123"})
	code, _ = a.req("POST", "/api/password", map[string]string{"old": "nope-nope", "new": "newpassword1"})
	expect(t, code, 401, "change password with wrong current one")
	code, _ = a.req("POST", "/api/password", map[string]string{"old": "password123", "new": "newpassword1"})
	expect(t, code, 200, "change password")
	code, _ = a.req("GET", "/api/me", nil)
	expect(t, code, 200, "this session continues")
	code, _ = c.req("GET", "/api/me", nil)
	expect(t, code, 401, "other session ended")
	code, _ = c.req("POST", "/api/login", map[string]string{"name": "devon", "password": "newpassword1"})
	expect(t, code, 200, "new password works")
}

func TestLoginLimit(t *testing.T) {
	ts, _ := newTestServer(t, true)
	a := newClient(t, ts)
	a.signup("devon")
	b := newClient(t, ts)
	for i := 0; i < 5; i++ {
		b.req("POST", "/api/login", map[string]string{"name": "devon", "password": "wrong-password"})
	}
	code, _ := b.req("POST", "/api/login", map[string]string{"name": "devon", "password": "password123"})
	expect(t, code, 429, "locked after five failures")
}

func TestSignupOff(t *testing.T) {
	ts, _ := newTestServer(t, false)
	a := newClient(t, ts)
	code, _ := a.req("POST", "/api/signup", map[string]string{"name": "devon", "password": "password123"})
	expect(t, code, 403, "signup turned off")
	_, m := a.req("GET", "/api/config", nil)
	if m["signup"] != false {
		t.Fatal("config should report signup off")
	}
}

func TestRequestHeaderRequired(t *testing.T) {
	ts, _ := newTestServer(t, true)
	a := newClient(t, ts)
	code, _ := a.do("POST", "/api/signup", `{"name":"devon","password":"password123"}`, false)
	expect(t, code, 403, "POST without the request header")
}

func TestProjectsAndSharing(t *testing.T) {
	ts, dir := newTestServer(t, true)
	a, b, c := newClient(t, ts), newClient(t, ts), newClient(t, ts)
	a.signup("devon")
	bid := b.signup("alex")
	cid := c.signup("sam")

	code, p := a.req("POST", "/api/projects", map[string]any{"name": "House", "content": `{"pages":[]}`})
	expect(t, code, 200, "create")
	id := p["id"].(string)
	code, _ = a.req("POST", "/api/projects", map[string]any{"name": "Bad", "content": "not json"})
	expect(t, code, 400, "content must be JSON")

	code, _ = b.req("GET", "/api/projects/"+id, nil)
	expect(t, code, 404, "not shared yet")
	code, _ = b.req("PUT", "/api/projects/"+id+"/shares", map[string]any{"shares": map[string]string{bid: "edit"}})
	expect(t, code, 404, "cannot share someone else's project")

	code, p = a.req("PUT", "/api/projects/"+id+"/shares", map[string]any{"shares": map[string]string{bid: "view", cid: "edit", "nobody": "edit"}})
	expect(t, code, 200, "share")
	if sh := p["shares"].(map[string]any); len(sh) != 2 {
		t.Fatalf("unknown users must be dropped from shares: %v", sh)
	}

	code, p = b.req("GET", "/api/projects/"+id, nil)
	expect(t, code, 200, "viewer can open")
	if p["project"].(map[string]any)["access"] != "view" {
		t.Fatal("viewer access")
	}
	if _, ok := p["project"].(map[string]any)["shares"]; ok {
		t.Fatal("only the owner sees the share list")
	}
	code, _ = b.req("PUT", "/api/projects/"+id, map[string]any{"rev": 1, "content": "{}"})
	expect(t, code, 403, "viewer cannot save")
	code, _ = b.req("DELETE", "/api/projects/"+id, nil)
	expect(t, code, 403, "viewer cannot delete")
	code, _ = b.req("POST", "/api/projects/"+id+"/lock", nil)
	expect(t, code, 403, "viewer cannot lock")

	// edit lock: one editor at a time
	code, _ = a.req("POST", "/api/projects/"+id+"/lock", nil)
	expect(t, code, 200, "owner takes the lock")
	code, m := c.req("POST", "/api/projects/"+id+"/lock", nil)
	expect(t, code, 409, "editor waits for the lock")
	if m["project"].(map[string]any)["lockedBy"] != "devon" {
		t.Fatalf("lock holder name: %v", m)
	}
	code, m = c.req("PUT", "/api/projects/"+id, map[string]any{"rev": 1, "content": "{}"})
	expect(t, code, 409, "editor cannot save while locked")
	if m["error"] != "locked" {
		t.Fatal("expected a locked error")
	}
	code, p = a.req("PUT", "/api/projects/"+id, map[string]any{"name": "House v2", "rev": 1, "content": `{"v":2}`})
	expect(t, code, 200, "owner saves")
	if p["rev"].(float64) != 2 || p["name"] != "House v2" {
		t.Fatalf("revision and name after save: %v", p)
	}
	a.req("POST", "/api/projects/"+id+"/unlock", nil)
	code, _ = c.req("POST", "/api/projects/"+id+"/lock", nil)
	expect(t, code, 200, "editor gets the lock once released")

	// revision check
	code, m = c.req("PUT", "/api/projects/"+id, map[string]any{"rev": 1, "content": `{"v":3}`})
	expect(t, code, 409, "stale revision")
	if m["error"] != "conflict" || m["project"].(map[string]any)["updatedByName"] != "devon" {
		t.Fatalf("conflict details: %v", m)
	}
	code, _ = c.req("PUT", "/api/projects/"+id, map[string]any{"rev": 1, "force": true, "content": `{"v":3}`})
	expect(t, code, 200, "forced save")
	_, p = a.req("GET", "/api/projects/"+id, nil)
	var saved map[string]any
	if err := json.Unmarshal([]byte(p["content"].(string)), &saved); err != nil || saved["v"] != float64(3) || saved["trace"] == nil {
		t.Fatalf("content after forced save must preserve project trace state: %v (%v)", p["content"], err)
	}

	// lists
	var list []map[string]any
	_, body := b.do("GET", "/api/projects", "", false)
	json.Unmarshal([]byte(body), &list)
	if len(list) != 1 || list[0]["ownerName"] != "devon" {
		t.Fatalf("viewer list: %v", list)
	}
	_, body = b.do("GET", "/api/users", "", false)
	if !strings.Contains(body, `"name":"sam"`) || strings.Contains(body, "hash") || strings.Contains(body, "salt") {
		t.Fatalf("user list must hold names only: %s", body)
	}

	// only the owner deletes
	code, _ = a.req("DELETE", "/api/projects/"+id, nil)
	expect(t, code, 200, "owner deletes")
	if _, err := os.Stat(filepath.Join(dir, "projects", id+".osp")); !os.IsNotExist(err) {
		t.Fatal("project file should be gone")
	}
}

func traceCreateTestOperation(opID, recordType, recordID string, fields map[string]any) traceOperation {
	patch := map[string]traceFieldChange{"id": {Value: recordID}}
	for field, value := range fields {
		patch[field] = traceFieldChange{Value: value}
	}
	return traceOperation{ID: opID, Kind: "create", RecordType: recordType, RecordID: recordID, Fields: patch}
}

func traceUpdateTestOperation(opID, recordType, recordID string, fields map[string]traceFieldChange, recordRevision int) traceOperation {
	return traceOperation{ID: opID, Kind: "update", RecordType: recordType, RecordID: recordID, BaseRecordRevision: recordRevision, Fields: fields}
}

func TestTraceOperationsIgnoreProjectLockAndMergeByField(t *testing.T) {
	ts, _ := newTestServer(t, true)
	owner, editor, viewer := newClient(t, ts), newClient(t, ts), newClient(t, ts)
	owner.signup("owner")
	editorID := editor.signup("editor")
	viewerID := viewer.signup("viewer")
	code, project := owner.req("POST", "/api/projects", map[string]any{"name": "Trace", "content": `{"pages":[]}`})
	expect(t, code, 200, "create project")
	id := project["id"].(string)
	owner.req("PUT", "/api/projects/"+id+"/shares", map[string]any{"shares": map[string]string{editorID: "edit", viewerID: "view"}})
	owner.req("POST", "/api/projects/"+id+"/lock", nil)

	code, _ = viewer.req("GET", "/api/projects/"+id+"/trace", nil)
	expect(t, code, 200, "viewer can read trace")
	code, _ = viewer.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{
		traceCreateTestOperation("viewer-create-1", "room", "room1", map[string]any{"name": "Denied"}),
	}})
	expect(t, code, 403, "viewer cannot write trace")

	panel := traceCreateTestOperation("editor-panel-1", "panel", "panel1", map[string]any{"name": "Main", "tag": "PNL1"})
	circuit := traceCreateTestOperation("editor-circuit-1", "circuit", "circuit1", map[string]any{
		"fn": "1", "panelId": "panel1", "slot": "1", "amps": "15", "poles": 1, "protection": "Standard",
	})
	device := traceCreateTestOperation("editor-device-1", "device", "device1", map[string]any{
		"circuitId": "circuit1", "type": "receptacle", "feed": map[string]any{"sourceType": "panel", "sourceId": "panel1", "conductors": []any{}},
	})
	generation := traceOperation{ID: "editor-generation-1", Kind: "create", RecordType: "generation", RecordID: "circuit1",
		Fields: map[string]traceFieldChange{"snapshot": {Value: map[string]any{"devices": map[string]any{"device1": "native1"}, "pageIds": []any{"page1"}}}}}
	code, response := editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{panel, circuit, device, generation}})
	expect(t, code, 200, "edit shared trace while owner holds project lock")
	results := response["results"].([]any)
	for _, raw := range results {
		if !raw.(map[string]any)["accepted"].(bool) {
			t.Fatalf("trace op was not accepted: %v", raw)
		}
	}
	otherPanel := traceCreateTestOperation("editor-panel-2", "panel", "panel2", map[string]any{"name": "Subpanel", "tag": "PNL2"})
	_, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{otherPanel}})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("second panel should be accepted: %v", response)
	}
	invalidFeed := traceCreateTestOperation("editor-invalid-panel-feed", "device", "device-invalid-feed", map[string]any{
		"circuitId": "circuit1", "type": "receptacle",
		"feed": map[string]any{"sourceType": "panel", "sourceId": "missing-panel", "conductors": []any{}},
	})
	mismatchedFeed := traceCreateTestOperation("editor-mismatched-panel-feed", "device", "device-mismatched-feed", map[string]any{
		"circuitId": "circuit1", "type": "receptacle",
		"feed": map[string]any{"sourceType": "panel", "sourceId": "panel2", "conductors": []any{}},
	})
	_, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{invalidFeed, mismatchedFeed}})
	for _, raw := range response["results"].([]any) {
		result := raw.(map[string]any)
		if result["accepted"] == true || len(result["conflict"].([]any)) == 0 {
			t.Fatalf("server should reject a panel home run to a missing or mismatched panel: %v", result)
		}
	}
	box := traceCreateTestOperation("editor-box-1", "box", "box1", map[string]any{
		"name": "Shared box", "members": []any{"device1"},
	})
	deviceInBox := traceUpdateTestOperation("editor-device-box-1", "device", "device1", map[string]traceFieldChange{
		"boxId": {Base: nil, Value: "box1"},
	}, 1)
	_, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{box, deviceInBox}})
	for _, raw := range response["results"].([]any) {
		if !raw.(map[string]any)["accepted"].(bool) {
			t.Fatalf("server should accept a shared box and its member: %v", response)
		}
	}
	deviceWithMissingBox := traceCreateTestOperation("editor-device-missing-box", "device", "device-missing-box", map[string]any{
		"circuitId": "circuit1", "type": "receptacle", "boxId": "missing-box",
		"feed": map[string]any{"sourceType": "panel", "sourceId": "panel1", "conductors": []any{}},
	})
	_, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{deviceWithMissingBox}})
	missingBoxResult := response["results"].([]any)[0].(map[string]any)
	if missingBoxResult["accepted"] == true || len(missingBoxResult["conflict"].([]any)) == 0 {
		t.Fatalf("server should reject a missing shared-box reference: %v", missingBoxResult)
	}
	revision := response["trace"].(map[string]any)["revision"]
	code, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{panel}})
	expect(t, code, 200, "replay operation")
	if response["trace"].(map[string]any)["revision"] != revision || !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("replayed operation must be idempotent: %v", response)
	}

	room := traceCreateTestOperation("editor-room-1", "room", "room1", map[string]any{"name": "Living", "area": "Main"})
	_, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{room}})
	roomRevision := response["trace"].(map[string]any)["recordRevisions"].(map[string]any)["room"].(map[string]any)["room1"].(map[string]any)["revision"].(float64)
	first := traceUpdateTestOperation("editor-room-update1", "room", "room1", map[string]traceFieldChange{
		"name": {Base: "Living", BaseFieldRevision: 1, Value: "Kitchen"},
	}, int(roomRevision))
	second := traceUpdateTestOperation("editor-room-update2", "room", "room1", map[string]traceFieldChange{
		"name": {Base: "Living", BaseFieldRevision: 1, Value: "Laundry"},
	}, int(roomRevision))
	independent := traceUpdateTestOperation("editor-room-update3", "room", "room1", map[string]traceFieldChange{
		"area": {Base: "Main", BaseFieldRevision: 1, Value: "Upstairs"},
	}, int(roomRevision))
	_, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{first, second, independent}})
	results = response["results"].([]any)
	if !results[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("first field change should apply: %v", results[0])
	}
	conflict := results[1].(map[string]any)["conflict"].([]any)
	if len(conflict) != 1 || conflict[0].(map[string]any)["current"] != "Kitchen" {
		t.Fatalf("same-field edit should surface both values: %v", results[1])
	}
	if !results[2].(map[string]any)["accepted"].(bool) {
		t.Fatalf("independent field edit should merge: %v", results[2])
	}
	_, response = owner.req("GET", "/api/projects/"+id, nil)
	var content map[string]any
	if err := json.Unmarshal([]byte(response["content"].(string)), &content); err != nil {
		t.Fatal(err)
	}
	trace := content["trace"].(map[string]any)
	savedRoom := trace["rooms"].(map[string]any)["room1"].(map[string]any)
	if savedRoom["name"] != "Kitchen" || savedRoom["area"] != "Upstairs" {
		t.Fatalf("project save path lost or overwrote trace edits: %v", savedRoom)
	}
	code, _ = owner.req("PUT", "/api/projects/"+id, map[string]any{"rev": 1, "content": `{"pages":[],"trace":{"generation":{}}}`})
	expect(t, code, 200, "stale schematic save")
	_, response = owner.req("GET", "/api/projects/"+id+"/trace", nil)
	if response["trace"].(map[string]any)["generation"].(map[string]any)["circuit1"] == nil {
		t.Fatal("stale schematic save overwrote server trace generation metadata")
	}
	generationState := response["trace"].(map[string]any)
	generationRecordRevision := int(generationState["recordRevisions"].(map[string]any)["generation"].(map[string]any)["circuit1"].(map[string]any)["revision"].(float64))
	generationFieldRevision := int(generationState["fieldRevisions"].(map[string]any)["generation"].(map[string]any)["circuit1"].(map[string]any)["snapshot"].(float64))
	generationValue := generationState["generation"].(map[string]any)["circuit1"]
	removeGeneration := traceOperation{ID: "editor-generation-delete1", Kind: "delete", RecordType: "generation", RecordID: "circuit1",
		BaseRevision: int(generationState["revision"].(float64)), BaseRecordRevision: generationRecordRevision,
		Fields: map[string]traceFieldChange{"snapshot": {Base: generationValue, BaseFieldRevision: generationFieldRevision, Value: nil}}}
	code, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{removeGeneration}})
	expect(t, code, 200, "delete generated metadata for undo")
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("generation deletion should be accepted: %v", response["results"].([]any)[0])
	}
	deletedRevision := response["trace"].(map[string]any)["revision"]
	if _, exists := response["trace"].(map[string]any)["generation"].(map[string]any)["circuit1"]; exists {
		t.Fatal("generation deletion left the record in canonical state")
	}
	_, response = editor.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{removeGeneration}})
	if response["trace"].(map[string]any)["revision"] != deletedRevision ||
		!response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("generation deletion replay must be idempotent: %v", response)
	}
}

func TestTraceOperationBatchValidationIsAtomic(t *testing.T) {
	ts, _ := newTestServer(t, true)
	owner := newClient(t, ts)
	owner.signup("owner")
	code, project := owner.req("POST", "/api/projects", map[string]any{"name": "Atomic trace", "content": `{"pages":[]}`})
	expect(t, code, 200, "create project")
	id := project["id"].(string)

	room := traceCreateTestOperation("atomic-room-1", "room", "room1", map[string]any{"name": "Kitchen", "area": "Main"})
	invalidPhoto := traceUpdateTestOperation("atomic-photo-1", "device", "device1", map[string]traceFieldChange{
		"photos": {Base: nil, BaseFieldRevision: 0, Value: []any{map[string]any{"id": "photo1", "asset": "trace-photo-0123456789abcdef", "name": "bad.jpg"}}},
	}, 0)
	invalidPhoto.Attachments = map[string]string{
		"trace-photo-0123456789abcdef": "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString([]byte("not an image")),
	}
	code, _ = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{room, invalidPhoto}})
	expect(t, code, 400, "reject malformed later operation")

	_, response := owner.req("GET", "/api/projects/"+id+"/trace", nil)
	state := response["trace"].(map[string]any)
	if state["revision"] != float64(0) {
		t.Fatalf("failed batch must not advance the trace revision: %v", state["revision"])
	}
	if _, exists := state["rooms"].(map[string]any)["room1"]; exists {
		t.Fatal("failed batch committed an earlier operation")
	}
}

func TestTraceCircuitSlotConflictsAreRejected(t *testing.T) {
	ts, _ := newTestServer(t, true)
	owner := newClient(t, ts)
	owner.signup("owner")
	code, project := owner.req("POST", "/api/projects", map[string]any{"name": "Trace slots", "content": `{"pages":[]}`})
	expect(t, code, 200, "create project")
	id := project["id"].(string)

	panel := traceCreateTestOperation("slots-panel-1", "panel", "panel1", map[string]any{"name": "Main", "tag": "PNL1"})
	_, response := owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{panel}})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("create panel: %v", response)
	}
	createCircuit := func(opID, recordID, slot string, poles int) traceOperation {
		return traceCreateTestOperation(opID, "circuit", recordID, map[string]any{
			"fn": recordID, "panelId": "panel1", "slot": slot, "poles": poles,
		})
	}
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{
		"operations": []traceOperation{createCircuit("slots-circuit-1", "circuit1", "1,3", 2)},
	})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("create two-pole circuit: %v", response)
	}
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{
		"operations": []traceOperation{createCircuit("slots-circuit-2", "circuit2", "2", 1)},
	})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("nonoverlapping slot should be accepted: %v", response)
	}

	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{
		"operations": []traceOperation{createCircuit("slots-circuit-3", "circuit3", "3", 1)},
	})
	if len(response["results"].([]any)) != 1 ||
		response["results"].([]any)[0].(map[string]any)["conflict"] == nil {
		t.Fatalf("overlapping second pole should conflict: %v", response)
	}
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{
		"operations": []traceOperation{createCircuit("slots-circuit-bad", "circuit-bad", "1,3,5", 2)},
	})
	if len(response["results"].([]any)) != 1 ||
		response["results"].([]any)[0].(map[string]any)["conflict"] == nil {
		t.Fatalf("malformed slot list should conflict: %v", response)
	}
	state := response["trace"].(map[string]any)
	if _, exists := state["circuits"].(map[string]any)["circuit-bad"]; exists {
		t.Fatal("invalid slot operation was committed")
	}
}

func TestTraceCycleErrorsAreDeterministic(t *testing.T) {
	state := traceDefaultState()
	traceRecords(state, "circuit")["circuit1"] = map[string]any{"fn": "CKT1"}
	devices := traceRecords(state, "device")
	devices["device-a"] = map[string]any{"circuitId": "circuit1", "feed": map[string]any{"sourceType": "device", "sourceId": "device-b"}}
	devices["device-b"] = map[string]any{"circuitId": "circuit1", "feed": map[string]any{"sourceType": "device", "sourceId": "device-a"}}
	for i := 0; i < 100; i++ {
		issues := traceGraphErrors(state)
		if len(issues) != 1 || issues[0] != "device:device-a:cycle" {
			t.Fatalf("cycle errors changed between validations: %v", issues)
		}
	}
	devices["device-0"] = map[string]any{"circuitId": "circuit1", "feed": map[string]any{"sourceType": "device", "sourceId": "device-b"}}
	issues := traceGraphErrors(state)
	if len(issues) != 1 || issues[0] != "device:device-a:cycle" {
		t.Fatalf("a downstream device must not change the cycle identity: %v", issues)
	}
}

func TestTraceTopologyConflictsPreserveTheLastValidGraph(t *testing.T) {
	ts, _ := newTestServer(t, true)
	owner := newClient(t, ts)
	owner.signup("owner")
	code, project := owner.req("POST", "/api/projects", map[string]any{"name": "Trace topology", "content": `{"pages":[]}`})
	expect(t, code, 200, "create project")
	id := project["id"].(string)

	panelFeed := map[string]any{"sourceType": "panel", "sourceId": "panel1", "conductors": []any{}}
	ops := []traceOperation{
		traceCreateTestOperation("topology-panel", "panel", "panel1", map[string]any{"name": "Main", "tag": "PNL1"}),
		traceCreateTestOperation("topology-circuit", "circuit", "circuit1", map[string]any{
			"fn": "CKT1", "panelId": "panel1", "slot": "1", "poles": 1,
		}),
		traceCreateTestOperation("topology-device-a", "device", "device-a", map[string]any{
			"circuitId": "circuit1", "type": "receptacle", "feed": panelFeed,
		}),
		traceCreateTestOperation("topology-device-b", "device", "device-b", map[string]any{
			"circuitId": "circuit1", "type": "light", "feed": panelFeed,
		}),
	}
	_, response := owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": ops})
	for _, result := range response["results"].([]any) {
		if !result.(map[string]any)["accepted"].(bool) {
			t.Fatalf("create valid trace graph: %v", response)
		}
	}

	deviceFeed := map[string]any{"sourceType": "device", "sourceId": "device-b", "conductors": []any{}}
	updateA := traceUpdateTestOperation("topology-update-a", "device", "device-a", map[string]traceFieldChange{
		"feed": {Base: panelFeed, BaseFieldRevision: 1, Value: deviceFeed},
	}, 1)
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{updateA}})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("first acyclic feed change should be accepted: %v", response)
	}
	before := response["trace"].(map[string]any)
	beforeRevision := before["revision"]

	cycleFeed := map[string]any{"sourceType": "device", "sourceId": "device-a", "conductors": []any{}}
	updateB := traceUpdateTestOperation("topology-update-b", "device", "device-b", map[string]traceFieldChange{
		"feed": {Base: panelFeed, BaseFieldRevision: 1, Value: cycleFeed},
	}, 1)
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{updateB}})
	result := response["results"].([]any)[0].(map[string]any)
	conflicts, ok := result["conflict"].([]any)
	if !ok || len(conflicts) != 1 {
		t.Fatalf("cycle must be returned as an explicit topology conflict: %v", response)
	}
	conflict := conflicts[0].(map[string]any)
	current, ok := conflict["current"].(string)
	if conflict["field"] != "topology" || !ok || !strings.Contains(current, "device:device-a:cycle") ||
		conflict["value"] != "invalid relationship" {
		t.Fatalf("topology conflict must report the current and attempted relationship: %v", conflict)
	}
	after := response["trace"].(map[string]any)
	if after["revision"] != beforeRevision {
		t.Fatalf("rejected cycle must not advance revision: before=%v after=%v", beforeRevision, after["revision"])
	}
	devices := after["devices"].(map[string]any)
	feed := devices["device-b"].(map[string]any)["feed"].(map[string]any)
	if feed["sourceType"] != "panel" || feed["sourceId"] != "panel1" {
		t.Fatalf("rejected cycle must preserve the last valid panel feed: %v", feed)
	}
}

func TestTraceDeleteEditConflictCanBeExplicitlyRestored(t *testing.T) {
	ts, _ := newTestServer(t, true)
	owner := newClient(t, ts)
	owner.signup("owner")
	code, project := owner.req("POST", "/api/projects", map[string]any{"name": "Trace conflict", "content": `{"pages":[]}`})
	expect(t, code, 200, "create project")
	id := project["id"].(string)

	room := traceCreateTestOperation("delete-edit-room", "room", "room1", map[string]any{"name": "Kitchen", "area": "Main"})
	_, response := owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{room}})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("create room: %v", response)
	}
	remove := traceOperation{ID: "delete-edit-remove", Kind: "delete", RecordType: "room", RecordID: "room1", BaseRecordRevision: 1}
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{remove}})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("delete room: %v", response)
	}

	localEdit := traceUpdateTestOperation("delete-edit-stale", "room", "room1", map[string]traceFieldChange{
		"name": {Base: "Kitchen", BaseFieldRevision: 1, Value: "Local kitchen"},
	}, 1)
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{localEdit}})
	conflict := response["results"].([]any)[0].(map[string]any)["conflict"].([]any)
	if len(conflict) != 1 || conflict[0].(map[string]any)["field"] != "record" {
		t.Fatalf("stale edit after deletion must surface a delete/edit conflict: %v", response)
	}

	restore := traceOperation{
		ID: "delete-edit-restore", Kind: "restore", RecordType: "room", RecordID: "room1",
		BaseRevision: int(response["trace"].(map[string]any)["revision"].(float64)), BaseRecordRevision: 2,
		Fields: map[string]traceFieldChange{"name": {Base: "Kitchen", BaseFieldRevision: 1, Value: "Local kitchen"}},
	}
	_, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{restore}})
	if !response["results"].([]any)[0].(map[string]any)["accepted"].(bool) {
		t.Fatalf("explicit restore must preserve the selected local edit: %v", response)
	}
	roomRecord := response["trace"].(map[string]any)["rooms"].(map[string]any)["room1"].(map[string]any)
	if roomRecord["deleted"] == true || roomRecord["name"] != "Local kitchen" {
		t.Fatalf("explicit restore should preserve the record identity and chosen edit: %v", roomRecord)
	}
}

func TestTracePhotoValidationPersistenceAndProjectIsolation(t *testing.T) {
	ts, dir := newTestServer(t, true)
	owner, other := newClient(t, ts), newClient(t, ts)
	owner.signup("owner")
	otherID := other.signup("other")
	code, project := owner.req("POST", "/api/projects", map[string]any{"name": "Photos", "content": `{"pages":[]}`})
	expect(t, code, 200, "create project")
	id := project["id"].(string)

	var jpegBytes bytes.Buffer
	picture := image.NewRGBA(image.Rect(0, 0, 2, 2))
	for y := 0; y < 2; y++ {
		for x := 0; x < 2; x++ {
			picture.Set(x, y, color.RGBA{R: 80, G: 120, B: 160, A: 255})
		}
	}
	if err := jpeg.Encode(&jpegBytes, picture, nil); err != nil {
		t.Fatal(err)
	}
	assetID := "trace-photo-0123456789abcdef"
	dataURL := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(jpegBytes.Bytes())
	panel := traceCreateTestOperation("photo-panel-1", "panel", "panel1", map[string]any{"name": "Main", "tag": "PNL1"})
	circuit := traceCreateTestOperation("photo-circuit-1", "circuit", "circuit1", map[string]any{
		"fn": "1", "panelId": "panel1", "amps": "15", "poles": 1, "protection": "Standard",
	})
	device := traceCreateTestOperation("photo-device-1", "device", "device1", map[string]any{
		"circuitId": "circuit1", "type": "receptacle", "feed": map[string]any{"sourceType": "unknown", "sourceId": "", "conductors": []any{}},
	})
	photos := traceUpdateTestOperation("photo-upload-1", "device", "device1", map[string]traceFieldChange{
		"photos": {Base: nil, BaseFieldRevision: 0, Value: []any{map[string]any{"id": "photo1", "asset": assetID, "name": "outlet.jpg"}}},
	}, 1)
	photos.Attachments = map[string]string{assetID: dataURL}
	code, response := owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{panel, circuit, device, photos}})
	expect(t, code, 200, "upload validated trace photo")
	if _, ok := response["assets"].(map[string]any)[assetID]; !ok {
		t.Fatalf("uploaded image missing from response: %v", response["assets"])
	}
	if _, err := os.Stat(filepath.Join(dir, "projects", id+".trace-assets", assetID+".jpg")); err != nil {
		t.Fatalf("photo must be stored under its project: %v", err)
	}
	_, uploaded := owner.req("GET", "/api/projects/"+id+"/trace", nil)
	uploadedRevision := uploaded["trace"].(map[string]any)["revision"]
	code, replayed := owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{photos}})
	expect(t, code, 200, "replay photo upload")
	if replayed["trace"].(map[string]any)["revision"] != uploadedRevision {
		t.Fatal("replaying an acknowledged photo upload must not advance the trace revision")
	}
	if _, ok := replayed["assets"].(map[string]any)[assetID]; !ok {
		t.Fatalf("replayed upload must return its existing photo: %v", replayed["assets"])
	}

	replacementID := "trace-photo-fedcba9876543210"
	replacement := traceUpdateTestOperation("photo-replace-1", "device", "device1", map[string]traceFieldChange{
		"photos": {Base: []any{map[string]any{"id": "photo1", "asset": assetID, "name": "outlet.jpg"}}, BaseFieldRevision: 1,
			Value: []any{map[string]any{"id": "photo2", "asset": replacementID, "name": "replacement.jpg"}}},
	}, 2)
	replacement.Attachments = map[string]string{replacementID: dataURL}
	replacement.RemoveAttachments = []string{assetID}
	code, replaced := owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{replacement}})
	expect(t, code, 200, "replace photo")
	if _, ok := replaced["assets"].(map[string]any)[replacementID]; !ok {
		t.Fatalf("replacement photo missing from response: %v", replaced["assets"])
	}
	if _, ok := replaced["assets"].(map[string]any)[assetID]; ok {
		t.Fatal("replaced photo must no longer be returned")
	}
	code, replayed = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{replacement}})
	expect(t, code, 200, "replay photo replacement")
	if replayed["trace"].(map[string]any)["revision"] != replaced["trace"].(map[string]any)["revision"] {
		t.Fatal("replaying a photo replacement must not advance the trace revision")
	}
	if _, ok := replayed["assets"].(map[string]any)[replacementID]; !ok {
		t.Fatalf("replayed replacement must return its existing photo: %v", replayed["assets"])
	}

	code, _ = other.req("GET", "/api/projects/"+id+"/trace", nil)
	expect(t, code, 404, "another account cannot read project photos")
	owner.req("PUT", "/api/projects/"+id+"/shares", map[string]any{"shares": map[string]string{otherID: "view"}})
	code, shared := other.req("GET", "/api/projects/"+id+"/trace", nil)
	expect(t, code, 200, "shared viewer can read project trace and photos")
	if _, ok := shared["assets"].(map[string]any)[replacementID]; !ok {
		t.Fatalf("shared viewer cannot read the authorized photo: %v", shared["assets"])
	}
	code, _ = other.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{
		traceCreateTestOperation("viewer-photo-write", "room", "forbidden-room", map[string]any{"name": "Denied"}),
	}})
	expect(t, code, 403, "shared viewer cannot modify trace records")

	invalidID := "trace-photo-invalid123456"
	invalid := traceUpdateTestOperation("photo-invalid-1", "device", "device1", map[string]traceFieldChange{
		"photos": {Base: []any{map[string]any{"id": "photo2", "asset": replacementID, "name": "replacement.jpg"}}, BaseFieldRevision: 2,
			Value: []any{map[string]any{"id": "photo3", "asset": invalidID, "name": "bad.jpg"}}},
	}, 3)
	invalid.Attachments = map[string]string{invalidID: "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString([]byte("not an image"))}
	code, _ = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{invalid}})
	expect(t, code, 400, "reject invalid image content")
	_, beforeOversize := owner.req("GET", "/api/projects/"+id+"/trace", nil)
	oversizeID := "trace-photo-oversize123456"
	oversized := traceUpdateTestOperation("photo-oversize-1", "device", "device1", map[string]traceFieldChange{
		"photos": {Base: []any{map[string]any{"id": "photo2", "asset": replacementID, "name": "replacement.jpg"}}, BaseFieldRevision: 2,
			Value: []any{map[string]any{"id": "photo3", "asset": oversizeID, "name": "large.jpg"}}},
	}, 3)
	oversized.Attachments = map[string]string{
		oversizeID: "data:image/jpeg;base64," +
			base64.StdEncoding.EncodeToString(make([]byte, maxTracePhotoBytes+1)),
	}
	code, _ = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{oversized}})
	expect(t, code, http.StatusRequestEntityTooLarge, "reject oversized photo data")
	_, afterOversize := owner.req("GET", "/api/projects/"+id+"/trace", nil)
	if afterOversize["revision"] != beforeOversize["revision"] {
		t.Fatalf("oversized photo rejection must not advance trace state: before=%v after=%v",
			beforeOversize["revision"], afterOversize["revision"])
	}
	remove := traceUpdateTestOperation("photo-remove-1", "device", "device1", map[string]traceFieldChange{
		"photos": {Base: []any{map[string]any{"id": "photo2", "asset": replacementID, "name": "replacement.jpg"}}, BaseFieldRevision: 2, Value: []any{}},
	}, 3)
	remove.RemoveAttachments = []string{replacementID}
	code, response = owner.req("POST", "/api/projects/"+id+"/trace/ops", map[string]any{"operations": []traceOperation{remove}})
	expect(t, code, 200, "remove photo")
	if len(response["removedAssets"].([]any)) != 1 {
		t.Fatalf("removed photo must be acknowledged: %v", response)
	}
	if _, err := os.Stat(filepath.Join(dir, "projects", id+".trace-assets", replacementID+".jpg")); !os.IsNotExist(err) {
		t.Fatalf("removed photo data should be deleted: %v", err)
	}
}

func TestDataFiles(t *testing.T) {
	ts, dir := newTestServer(t, true)
	a, b := newClient(t, ts), newClient(t, ts)
	aid := a.signup("devon")
	b.signup("alex")

	code, _ := a.req("PUT", "/api/data/prefs.json", map[string]string{"theme": "dark"})
	expect(t, code, 200, "write prefs")
	_, body := b.do("GET", "/api/data/prefs.json", "", false)
	if body != "" {
		t.Fatalf("prefs are per user, got %q", body)
	}
	a.req("PUT", "/api/data/parts.json", map[string]any{"parts": []string{"x"}})
	_, body = b.do("GET", "/api/data/parts.json", "", false)
	if !strings.Contains(body, `"x"`) {
		t.Fatal("parts are shared")
	}
	a.req("PUT", "/api/data/manufacturers.json", map[string]any{"manufacturers": []map[string]string{{"code": "DEV", "name": "Devon Controls"}}})
	_, body = b.do("GET", "/api/data/manufacturers.json", "", false)
	if !strings.Contains(body, `"DEV"`) {
		t.Fatal("the manufacturer list is shared")
	}
	for _, bad := range []string{"users.json", "sessions.json", "..%2Fusers.json", "autosave.json"} {
		code, _ := a.do("GET", "/api/data/"+bad, "", false)
		if code == 200 {
			t.Fatalf("%s must not be readable", bad)
		}
	}
	a.do("PUT", "/api/autosave", `{"project":1}`, true)
	_, body = a.do("GET", "/api/autosave", "", false)
	if body != `{"project":1}` {
		t.Fatalf("autosave: %q", body)
	}
	if _, err := os.Stat(filepath.Join(dir, "users", aid, "autosave.json")); err != nil {
		t.Fatal("autosave is stored per user")
	}
	a.do("PUT", "/api/autosave", "", true)
	_, body = a.do("GET", "/api/autosave", "", false)
	if body != "" {
		t.Fatal("empty autosave clears it")
	}
}

func TestSessionsSurviveRestart(t *testing.T) {
	defaultIter = 1000
	dir := t.TempDir()
	s1, _ := newServer(config{Data: dir, Signup: true, Secure: "never"})
	ts1 := httptest.NewServer(s1.routes())
	a := newClient(t, ts1)
	a.signup("devon")
	a.req("POST", "/api/projects", map[string]any{"name": "Kept", "content": "{}"})
	u, _ := http.NewRequest("GET", ts1.URL, nil)
	cookies := a.c.Jar.Cookies(u.URL)
	ts1.Close()

	s2, err := newServer(config{Data: dir, Signup: true, Secure: "never"})
	if err != nil {
		t.Fatal(err)
	}
	ts2 := httptest.NewServer(s2.routes())
	defer ts2.Close()
	b := newClient(t, ts2)
	u2, _ := http.NewRequest("GET", ts2.URL, nil)
	b.c.Jar.SetCookies(u2.URL, cookies)
	_, body := b.do("GET", "/api/projects", "", false)
	if !strings.Contains(body, `"name":"Kept"`) {
		t.Fatalf("after restart: %s", body)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "sessions.json"))
	if strings.Contains(string(raw), cookies[0].Value) {
		t.Fatal("sessions.json must not hold the raw token")
	}
}

func TestUserNameCannotBreakPage(t *testing.T) {
	ts, _ := newTestServer(t, true)
	a := newClient(t, ts)
	code, _ := a.req("POST", "/api/signup", map[string]string{"name": "a</script>", "password": "password123"})
	expect(t, code, 400, "names are limited to safe characters")
}
