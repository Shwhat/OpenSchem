package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

const (
	maxTraceBody        = 16 << 20
	maxTraceOperations  = 100
	maxTracePhotoBytes  = 2 << 20
	maxTracePhotoPixels = 20_000_000
)

var (
	traceIDPattern    = regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,128}$`)
	traceOpPattern    = regexp.MustCompile(`^[A-Za-z0-9_-]{8,80}$`)
	traceAssetPattern = regexp.MustCompile(`^trace-photo-[A-Za-z0-9_-]{8,80}$`)
)

type traceFieldChange struct {
	Base              any `json:"base"`
	BaseFieldRevision int `json:"baseFieldRevision,omitempty"`
	Value             any `json:"value"`
}

type traceOperation struct {
	ID                 string                      `json:"id"`
	BaseRevision       int                         `json:"baseRevision"`
	BaseRecordRevision int                         `json:"baseRecordRevision,omitempty"`
	Kind               string                      `json:"kind"`
	RecordType         string                      `json:"recordType"`
	RecordID           string                      `json:"recordId"`
	Fields             map[string]traceFieldChange `json:"fields"`
	Attachments        map[string]string           `json:"attachments,omitempty"`
	RemoveAttachments  []string                    `json:"removeAttachments,omitempty"`
}

type traceOperationResult struct {
	ID       string           `json:"id"`
	Accepted bool             `json:"accepted"`
	Conflict []map[string]any `json:"conflict,omitempty"`
}

type traceRequestError string

func (e traceRequestError) Error() string { return string(e) }

type traceLimitError string

func (e traceLimitError) Error() string { return string(e) }

var traceRecordTypes = map[string][]string{
	"room":       {"name", "area", "order", "deleted"},
	"panel":      {"name", "tag", "nativeId", "imported", "deleted"},
	"circuit":    {"fn", "panelId", "slot", "amps", "poles", "protection", "protectionSource", "description", "breakerId", "breakerTag", "imported", "deleted"},
	"device":     {"circuitId", "type", "roomId", "location", "feed", "verified", "details", "control", "boxId", "tag", "nativeId", "order", "photos", "deleted"},
	"box":        {"roomId", "location", "members", "gangCount", "name", "nativeId", "deleted"},
	"generation": {"snapshot"},
}

func traceDefaultState() map[string]any {
	state := map[string]any{"schema": 1, "revision": 0}
	for _, key := range []string{"rooms", "panels", "circuits", "devices", "boxes", "generation", "fieldRevisions", "recordRevisions", "applied"} {
		state[key] = map[string]any{}
	}
	return state
}

func traceEnsureState(state map[string]any) map[string]any {
	if state == nil {
		return traceDefaultState()
	}
	defaults := traceDefaultState()
	for key, value := range defaults {
		if _, ok := state[key]; !ok {
			state[key] = value
		}
	}
	return state
}

func traceObject(value any) map[string]any {
	object, _ := value.(map[string]any)
	return object
}

func traceRecords(state map[string]any, recordType string) map[string]any {
	if recordType == "generation" {
		return traceObject(state["generation"])
	}
	plural := recordType + "s"
	if recordType == "box" {
		plural = "boxes"
	}
	return traceObject(state[plural])
}

func traceInteger(value any) int {
	switch n := value.(type) {
	case float64:
		return int(n)
	case int:
		return n
	case json.Number:
		i, _ := n.Int64()
		return int(i)
	default:
		return 0
	}
}

func traceStorePath(id string) string {
	return id + ".trace.json"
}

func traceAssetDir(dir, id string) string {
	return filepath.Join(dir, "projects", id+".trace-assets")
}

func traceAssetPath(dir, projectID, assetID string) string {
	return filepath.Join(traceAssetDir(dir, projectID), assetID+".jpg")
}

func traceStateFromProject(content []byte) map[string]any {
	var project map[string]json.RawMessage
	if json.Unmarshal(content, &project) != nil {
		return traceDefaultState()
	}
	raw := project["trace"]
	var state map[string]any
	if len(raw) != 0 && json.Unmarshal(raw, &state) == nil {
		return traceEnsureState(state)
	}
	return traceDefaultState()
}

func (s *Store) tracePath(id string) string {
	return filepath.Join(s.dir, "projects", traceStorePath(id))
}

func (s *Store) traceStateLocked(id string) (map[string]any, error) {
	var state map[string]any
	if err := readJSON(s.tracePath(id), &state); err != nil {
		return nil, err
	}
	if state == nil {
		content, err := os.ReadFile(s.projectPath(id))
		if err != nil {
			return nil, err
		}
		state = traceStateFromProject(content)
		if err := writeJSON(s.tracePath(id), state); err != nil {
			return nil, err
		}
	}
	return traceEnsureState(state), nil
}

func traceWithCanonicalState(content []byte, state map[string]any) ([]byte, error) {
	var project map[string]json.RawMessage
	if err := json.Unmarshal(content, &project); err != nil {
		return nil, err
	}
	traceBytes, err := json.Marshal(state)
	if err != nil {
		return nil, err
	}
	project["trace"] = traceBytes
	return json.Marshal(project)
}

func traceReferencedAssets(state map[string]any) map[string]bool {
	referenced := map[string]bool{}
	for _, rawDevice := range traceRecords(state, "device") {
		device := traceObject(rawDevice)
		if device == nil || device["deleted"] == true {
			continue
		}
		photos, _ := device["photos"].([]any)
		for _, rawPhoto := range photos {
			photo := traceObject(rawPhoto)
			if photo == nil {
				continue
			}
			if id, ok := photo["asset"].(string); ok && traceAssetPattern.MatchString(id) {
				referenced[id] = true
			}
		}
	}
	return referenced
}

func traceReadAssets(dir, projectID string, state map[string]any) (map[string]string, error) {
	assets := map[string]string{}
	for id := range traceReferencedAssets(state) {
		data, err := os.ReadFile(traceAssetPath(dir, projectID, id))
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		assets[id] = "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(data)
	}
	return assets, nil
}

func (s *Store) GetTrace(uid, id string) (map[string]any, map[string]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	project := s.projects[id]
	if project == nil || project.access(uid) == "" {
		return nil, nil, errNotFound
	}
	state, err := s.traceStateLocked(id)
	if err != nil {
		return nil, nil, err
	}
	assets, err := traceReadAssets(s.dir, id, state)
	return state, assets, err
}

func tracePhotoDataURL(value string) ([]byte, error) {
	const prefix = "data:image/jpeg;base64,"
	if !strings.HasPrefix(value, prefix) {
		return nil, traceRequestError("photo must be a JPEG data URL")
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(value, prefix))
	if err != nil {
		return nil, traceRequestError("photo data is not valid base64")
	}
	if len(data) == 0 || len(data) > maxTracePhotoBytes {
		return nil, traceLimitError("photo exceeds the 2 MB limit")
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || format != "jpeg" || config.Width < 1 || config.Height < 1 || int64(config.Width)*int64(config.Height) > maxTracePhotoPixels {
		return nil, traceRequestError("photo content is not a supported JPEG image")
	}
	return data, nil
}

func traceAllowedField(recordType, field string) bool {
	for _, allowed := range traceRecordTypes[recordType] {
		if field == allowed {
			return true
		}
	}
	return false
}

func traceConflict(field string, current, value any) map[string]any {
	format := func(v any) any {
		if _, ok := v.(string); ok {
			return v
		}
		data, err := json.Marshal(v)
		if err != nil {
			return fmt.Sprint(v)
		}
		return string(data)
	}
	return map[string]any{"field": field, "current": format(current), "value": format(value)}
}

func traceRevisionMap(state map[string]any, key, recordType, recordID string, create bool) map[string]any {
	root := traceObject(state[key])
	if root == nil {
		root = map[string]any{}
		state[key] = root
	}
	byType := traceObject(root[recordType])
	if byType == nil {
		if !create {
			return nil
		}
		byType = map[string]any{}
		root[recordType] = byType
	}
	byRecord := traceObject(byType[recordID])
	if byRecord == nil {
		if !create {
			return nil
		}
		byRecord = map[string]any{}
		byType[recordID] = byRecord
	}
	return byRecord
}

func traceGraphErrors(state map[string]any) []string {
	errorsFound := []string{}
	circuits, devices, rooms, panels, boxes := traceRecords(state, "circuit"), traceRecords(state, "device"), traceRecords(state, "room"), traceRecords(state, "panel"), traceRecords(state, "box")
	slotOwners := map[string]string{}
	for id, raw := range circuits {
		circuit := traceObject(raw)
		if circuit == nil || circuit["deleted"] == true {
			continue
		}
		if panelID, _ := circuit["panelId"].(string); panelID != "" {
			panel := traceObject(panels[panelID])
			if panel == nil || panel["deleted"] == true {
				errorsFound = append(errorsFound, "circuit:"+id+":panel")
			}
		}
		if slot, _ := circuit["slot"].(string); slot != "" {
			slots := traceCircuitSlots(circuit)
			if slots == nil {
				errorsFound = append(errorsFound, "circuit:"+id+":slot")
				continue
			}
			panelID, _ := circuit["panelId"].(string)
			for _, number := range slots {
				key := panelID + ":" + strconv.Itoa(number)
				if otherID, exists := slotOwners[key]; exists {
					errorsFound = append(errorsFound, "circuit:"+id+":slot")
					errorsFound = append(errorsFound, "circuit:"+otherID+":slot")
				} else {
					slotOwners[key] = id
				}
			}
		}
	}
	for id, raw := range devices {
		device := traceObject(raw)
		if device == nil || device["deleted"] == true {
			continue
		}
		circuitID, _ := device["circuitId"].(string)
		circuit := traceObject(circuits[circuitID])
		if circuitID == "" || circuit == nil || circuit["deleted"] == true {
			errorsFound = append(errorsFound, "device:"+id+":circuit")
		}
		if roomID, _ := device["roomId"].(string); roomID != "" {
			room := traceObject(rooms[roomID])
			if room == nil || room["deleted"] == true {
				errorsFound = append(errorsFound, "device:"+id+":room")
			}
		}
		if boxID, _ := device["boxId"].(string); boxID != "" {
			box := traceObject(boxes[boxID])
			if box == nil || box["deleted"] == true {
				errorsFound = append(errorsFound, "device:"+id+":box")
			}
		}
		feed := traceObject(device["feed"])
		if feed == nil {
			continue
		}
		sourceType, _ := feed["sourceType"].(string)
		switch sourceType {
		case "device":
			sourceID, _ := feed["sourceId"].(string)
			source := traceObject(devices[sourceID])
			if sourceID == id || source == nil || source["deleted"] == true || circuitID == "" || source["circuitId"] != circuitID {
				errorsFound = append(errorsFound, "device:"+id+":feed")
			}
		case "panel":
			sourceID, _ := feed["sourceId"].(string)
			panel := traceObject(panels[sourceID])
			if sourceID == "" || panel == nil || panel["deleted"] == true || circuit == nil ||
				circuit["deleted"] == true || sourceID != circuit["panelId"] {
				errorsFound = append(errorsFound, "device:"+id+":feed")
			}
		case "unknown":
			sourceID, _ := feed["sourceId"].(string)
			if sourceID != "" {
				errorsFound = append(errorsFound, "device:"+id+":feed")
			}
		default:
			errorsFound = append(errorsFound, "device:"+id+":feed")
		}
	}
	visiting, visited := map[string]bool{}, map[string]bool{}
	stack := []string{}
	var visit func(string)
	visit = func(id string) {
		if visiting[id] {
			cycleID := id
			for i := len(stack) - 1; i >= 0 && stack[i] != id; i-- {
				if stack[i] < cycleID {
					cycleID = stack[i]
				}
			}
			errorsFound = append(errorsFound, "device:"+cycleID+":cycle")
			return
		}
		if visited[id] {
			return
		}
		visiting[id] = true
		stack = append(stack, id)
		device := traceObject(devices[id])
		feed := traceObject(device["feed"])
		if feed != nil && feed["sourceType"] == "device" {
			source, _ := feed["sourceId"].(string)
			if source != "" {
				visit(source)
			}
		}
		stack = stack[:len(stack)-1]
		delete(visiting, id)
		visited[id] = true
	}
	deviceIDs := make([]string, 0, len(devices))
	for id := range devices {
		deviceIDs = append(deviceIDs, id)
	}
	sort.Strings(deviceIDs)
	for _, id := range deviceIDs {
		raw := devices[id]
		if device := traceObject(raw); device != nil && device["deleted"] != true {
			visit(id)
		}
	}
	sort.Strings(errorsFound)
	return errorsFound
}

func traceCircuitSlots(circuit map[string]any) []int {
	slot, _ := circuit["slot"].(string)
	parts := strings.Split(slot, ",")
	if slot == "" || len(parts) > 2 {
		return nil
	}
	slots := make([]int, 0, len(parts))
	for _, part := range parts {
		number, err := strconv.Atoi(strings.TrimSpace(part))
		if err != nil || number < 1 {
			return nil
		}
		slots = append(slots, number)
	}
	if traceInteger(circuit["poles"]) == 2 && len(slots) == 1 {
		slots = append(slots, slots[0]+1)
	}
	if (traceInteger(circuit["poles"]) == 2 && len(slots) != 2) ||
		(traceInteger(circuit["poles"]) != 2 && len(slots) != 1) ||
		(len(slots) == 2 && slots[0] == slots[1]) {
		return nil
	}
	return slots
}

func traceStateCopy(state map[string]any) (map[string]any, error) {
	data, err := json.Marshal(state)
	if err != nil {
		return nil, err
	}
	var copy map[string]any
	if err := json.Unmarshal(data, &copy); err != nil {
		return nil, err
	}
	return traceEnsureState(copy), nil
}

func traceApplyGeneration(state map[string]any, op traceOperation, revision int) (map[string]any, []map[string]any, error) {
	candidate, err := traceStateCopy(state)
	if err != nil {
		return nil, nil, err
	}
	generations := traceObject(candidate["generation"])
	current, exists := generations[op.RecordID]
	change, ok := op.Fields["snapshot"]
	if !ok || len(op.Fields) != 1 {
		return nil, nil, traceRequestError("generation operation requires one snapshot field")
	}
	if op.Kind == "delete" {
		if !exists {
			traceObject(candidate["applied"])[op.ID] = revision
			return candidate, nil, nil
		}
		fieldRevisions := traceRevisionMap(candidate, "fieldRevisions", "generation", op.RecordID, false)
		currentFieldRevision := 0
		if fieldRevisions != nil {
			currentFieldRevision = traceInteger(fieldRevisions["snapshot"])
		}
		if change.Value != nil ||
			((change.BaseFieldRevision > 0 && currentFieldRevision != change.BaseFieldRevision) || !reflect.DeepEqual(current, change.Base)) {
			return nil, []map[string]any{traceConflict("snapshot", current, nil)}, nil
		}
		delete(generations, op.RecordID)
		nextRevision := revision + 1
		fieldRevisions = traceRevisionMap(candidate, "fieldRevisions", "generation", op.RecordID, true)
		fieldRevisions["snapshot"] = traceInteger(fieldRevisions["snapshot"]) + 1
		recordRevisions := traceRevisionMap(candidate, "recordRevisions", "generation", op.RecordID, true)
		recordRevisions["revision"] = traceInteger(recordRevisions["revision"]) + 1
		candidate["revision"] = nextRevision
		traceObject(candidate["applied"])[op.ID] = nextRevision
		return candidate, nil, nil
	}
	if op.Kind == "create" && exists {
		return nil, []map[string]any{traceConflict("snapshot", current, change.Value)}, nil
	}
	if op.Kind == "update" && !exists {
		return nil, []map[string]any{traceConflict("snapshot", nil, change.Value)}, nil
	}
	if op.Kind == "update" {
		fieldRevisions := traceRevisionMap(candidate, "fieldRevisions", "generation", op.RecordID, false)
		currentFieldRevision := 0
		if fieldRevisions != nil {
			currentFieldRevision = traceInteger(fieldRevisions["snapshot"])
		}
		if !reflect.DeepEqual(current, change.Value) &&
			((change.BaseFieldRevision > 0 && currentFieldRevision != change.BaseFieldRevision) || !reflect.DeepEqual(current, change.Base)) {
			return nil, []map[string]any{traceConflict("snapshot", current, change.Value)}, nil
		}
	}
	encoded, err := json.Marshal(change.Value)
	if err != nil {
		return nil, nil, err
	}
	if len(encoded) > 256<<10 {
		return nil, nil, traceLimitError("generation snapshot is too large")
	}
	generations[op.RecordID] = change.Value
	nextRevision := revision + 1
	fieldRevisions := traceRevisionMap(candidate, "fieldRevisions", "generation", op.RecordID, true)
	fieldRevisions["snapshot"] = traceInteger(fieldRevisions["snapshot"]) + 1
	recordRevisions := traceRevisionMap(candidate, "recordRevisions", "generation", op.RecordID, true)
	recordRevisions["revision"] = traceInteger(recordRevisions["revision"]) + 1
	candidate["revision"] = nextRevision
	traceObject(candidate["applied"])[op.ID] = nextRevision
	return candidate, nil, nil
}

func traceApplyOperation(state map[string]any, op traceOperation, revision int) (map[string]any, []map[string]any, error) {
	if !traceOpPattern.MatchString(op.ID) || !traceIDPattern.MatchString(op.RecordID) || len(traceRecordTypes[op.RecordType]) == 0 {
		return nil, nil, traceRequestError("invalid trace operation identity")
	}
	for _, assetID := range op.RemoveAttachments {
		if !traceAssetPattern.MatchString(assetID) {
			return nil, nil, traceRequestError("invalid photo attachment ID")
		}
	}
	if op.Kind != "create" && op.Kind != "update" && op.Kind != "delete" && op.Kind != "restore" {
		return nil, nil, traceRequestError("invalid trace operation kind")
	}
	if len(op.Fields) > 40 {
		return nil, nil, traceLimitError("too many trace fields")
	}
	if op.RecordType == "generation" {
		if op.Kind == "restore" {
			return nil, nil, traceRequestError("generation records cannot be restored")
		}
		if !traceOpPattern.MatchString(op.ID) || !traceIDPattern.MatchString(op.RecordID) {
			return nil, nil, traceRequestError("invalid generation operation identity")
		}
		return traceApplyGeneration(state, op, revision)
	}
	candidate, err := traceStateCopy(state)
	if err != nil {
		return nil, nil, err
	}
	records := traceRecords(candidate, op.RecordType)
	record := traceObject(records[op.RecordID])
	conflicts := []map[string]any{}
	desiredValues := map[string]any{}
	for field, change := range op.Fields {
		desiredValues[field] = change.Value
	}
	if op.Kind == "create" {
		if record != nil {
			return nil, []map[string]any{traceConflict("record", record, "create")}, nil
		}
		record = map[string]any{"id": op.RecordID}
		records[op.RecordID] = record
	} else if op.Kind == "restore" {
		if record == nil || record["deleted"] != true {
			return nil, []map[string]any{traceConflict("record", record, desiredValues)}, nil
		}
		recordsRevision := traceRevisionMap(candidate, "recordRevisions", op.RecordType, op.RecordID, false)
		currentRevision := 0
		if recordsRevision != nil {
			currentRevision = traceInteger(recordsRevision["revision"])
		}
		if op.BaseRecordRevision == 0 || currentRevision != op.BaseRecordRevision {
			return nil, []map[string]any{traceConflict("record", record, desiredValues)}, nil
		}
		record["deleted"] = false
	} else if record == nil || record["deleted"] == true {
		if op.Kind == "delete" {
			applied := traceObject(candidate["applied"])
			applied[op.ID] = revision
			return candidate, nil, nil
		}
		return nil, []map[string]any{traceConflict("record", record, desiredValues)}, nil
	} else if op.Kind == "delete" {
		recordsRevision := traceRevisionMap(candidate, "recordRevisions", op.RecordType, op.RecordID, false)
		currentRevision := 0
		if recordsRevision != nil {
			currentRevision = traceInteger(recordsRevision["revision"])
		}
		if op.BaseRecordRevision > 0 && currentRevision != op.BaseRecordRevision {
			return nil, []map[string]any{traceConflict("record", record, "delete")}, nil
		}
		record["deleted"] = true
	}
	if op.Kind == "update" || op.Kind == "restore" {
		for field, change := range op.Fields {
			if !traceAllowedField(op.RecordType, field) {
				return nil, nil, traceRequestError(fmt.Sprintf("field %q is not writable on %s records", field, op.RecordType))
			}
			current, exists := record[field]
			base, next := change.Base, change.Value
			if !exists {
				current = nil
			}
			fieldRevisions := traceRevisionMap(candidate, "fieldRevisions", op.RecordType, op.RecordID, false)
			currentFieldRevision := 0
			if fieldRevisions != nil {
				currentFieldRevision = traceInteger(fieldRevisions[field])
			}
			if !reflect.DeepEqual(current, next) &&
				((change.BaseFieldRevision > 0 && currentFieldRevision != change.BaseFieldRevision) || !reflect.DeepEqual(current, base)) {
				conflicts = append(conflicts, traceConflict(field, current, next))
				continue
			}
			record[field] = next
		}
	}
	if op.Kind == "create" {
		for field, change := range op.Fields {
			if field == "id" {
				if value, ok := change.Value.(string); !ok || value != op.RecordID {
					return nil, nil, traceRequestError("trace record ID does not match operation")
				}
				continue
			}
			if !traceAllowedField(op.RecordType, field) {
				return nil, nil, traceRequestError(fmt.Sprintf("field %q is not writable on %s records", field, op.RecordType))
			}
			record[field] = change.Value
		}
	}
	if len(conflicts) != 0 {
		return nil, conflicts, nil
	}
	encoded, err := json.Marshal(record)
	if err != nil {
		return nil, nil, err
	}
	if len(encoded) > 256<<10 {
		return nil, nil, traceLimitError("trace record is too large")
	}
	priorErrors := map[string]bool{}
	for _, issue := range traceGraphErrors(state) {
		priorErrors[issue] = true
	}
	for _, issue := range traceGraphErrors(candidate) {
		if !priorErrors[issue] {
			return nil, []map[string]any{traceConflict("topology", issue, "invalid relationship")}, nil
		}
	}
	nextRevision := revision + 1
	fieldRevisions := traceRevisionMap(candidate, "fieldRevisions", op.RecordType, op.RecordID, true)
	for field := range op.Fields {
		if field != "id" {
			fieldRevisions[field] = traceInteger(fieldRevisions[field]) + 1
		}
	}
	recordRevisions := traceRevisionMap(candidate, "recordRevisions", op.RecordType, op.RecordID, true)
	recordRevisions["revision"] = traceInteger(recordRevisions["revision"]) + 1
	candidate["revision"] = nextRevision
	applied := traceObject(candidate["applied"])
	applied[op.ID] = nextRevision
	return candidate, nil, nil
}

func (s *Store) ApplyTraceOperations(uid, id string, operations []traceOperation) (map[string]any, map[string]string, []string, []traceOperationResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	project := s.projects[id]
	if project == nil || project.access(uid) == "" {
		return nil, nil, nil, nil, errNotFound
	}
	if !canEdit(project.access(uid)) {
		return nil, nil, nil, nil, errForbidden
	}
	if len(operations) > maxTraceOperations {
		return nil, nil, nil, nil, traceLimitError("too many trace operations")
	}
	state, err := s.traceStateLocked(id)
	if err != nil {
		return nil, nil, nil, nil, err
	}
	results := make([]traceOperationResult, 0, len(operations))
	requestedRemovals := map[string]bool{}
	uploads := map[string][]byte{}
	stateChanged := false
	for _, op := range operations {
		applied := traceObject(state["applied"])
		if _, exists := applied[op.ID]; exists && traceOpPattern.MatchString(op.ID) {
			results = append(results, traceOperationResult{ID: op.ID, Accepted: true})
			for _, assetID := range op.RemoveAttachments {
				if traceAssetPattern.MatchString(assetID) {
					requestedRemovals[assetID] = true
				}
			}
			continue
		}
		if len(op.Attachments) > 10 {
			return nil, nil, nil, nil, traceLimitError("too many photo attachments in one operation")
		}
		decoded := map[string][]byte{}
		for assetID, dataURL := range op.Attachments {
			if !traceAssetPattern.MatchString(assetID) {
				return nil, nil, nil, nil, traceRequestError("invalid photo attachment ID")
			}
			data, err := tracePhotoDataURL(dataURL)
			if err != nil {
				return nil, nil, nil, nil, err
			}
			decoded[assetID] = data
		}
		candidate, conflicts, err := traceApplyOperation(state, op, traceInteger(state["revision"]))
		if err != nil {
			return nil, nil, nil, nil, err
		}
		if len(conflicts) > 0 {
			results = append(results, traceOperationResult{ID: op.ID, Conflict: conflicts})
			continue
		}
		if candidate == nil {
			results = append(results, traceOperationResult{ID: op.ID, Conflict: []map[string]any{traceConflict("operation", "not applied", "unknown")}})
			continue
		}
		refs := traceReferencedAssets(candidate)
		for assetID := range decoded {
			if !refs[assetID] {
				return nil, nil, nil, nil, traceRequestError("photo attachment is not referenced by the updated trace record")
			}
			if prior, exists := uploads[assetID]; exists && !bytes.Equal(prior, decoded[assetID]) {
				return nil, nil, nil, nil, errors.New("photo attachment ID contains different data in this batch")
			}
			uploads[assetID] = decoded[assetID]
		}
		state = candidate
		stateChanged = true
		for _, assetID := range op.RemoveAttachments {
			if traceAssetPattern.MatchString(assetID) {
				requestedRemovals[assetID] = true
			}
		}
		results = append(results, traceOperationResult{ID: op.ID, Accepted: true})
	}

	referenced := traceReferencedAssets(state)
	newUploads := map[string][]byte{}
	for assetID, data := range uploads {
		if !referenced[assetID] {
			continue
		}
		existing, readErr := os.ReadFile(traceAssetPath(s.dir, id, assetID))
		if errors.Is(readErr, os.ErrNotExist) {
			newUploads[assetID] = data
		} else if readErr != nil {
			return nil, nil, nil, nil, readErr
		} else if !bytes.Equal(existing, data) {
			return nil, nil, nil, nil, errors.New("photo attachment ID already contains different data")
		}
	}
	created := []string{}
	for assetID, data := range newUploads {
		path := traceAssetPath(s.dir, id, assetID)
		if err := writeAtomic(path, data); err != nil {
			for _, createdPath := range created {
				_ = os.Remove(createdPath)
			}
			return nil, nil, nil, nil, err
		}
		created = append(created, path)
	}
	if stateChanged {
		if err := writeJSON(s.tracePath(id), state); err != nil {
			for _, createdPath := range created {
				_ = os.Remove(createdPath)
			}
			return nil, nil, nil, nil, err
		}
	}
	removedAssets := []string{}
	for assetID := range requestedRemovals {
		if !referenced[assetID] {
			err := os.Remove(traceAssetPath(s.dir, id, assetID))
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				return nil, nil, nil, nil, err
			}
			removedAssets = append(removedAssets, assetID)
		}
	}
	assets, err := traceReadAssets(s.dir, id, state)
	if err != nil {
		return nil, nil, nil, nil, err
	}
	return state, assets, uniqueStrings(removedAssets), results, nil
}

func uniqueStrings(values []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(values))
	for _, value := range values {
		if !seen[value] {
			seen[value] = true
			out = append(out, value)
		}
	}
	return out
}

func decodeTraceRequest(r io.Reader, target any) error {
	decoder := json.NewDecoder(io.LimitReader(r, maxTraceBody+1))
	if err := decoder.Decode(target); err != nil {
		return err
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		if err == nil {
			return errors.New("trailing data in trace request")
		}
		return err
	}
	if decoder.InputOffset() > maxTraceBody {
		return errors.New("trace request too large")
	}
	return nil
}
