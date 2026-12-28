package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"

	"ferrum/internal/services"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (s *Server) webServices(ctx context.Context) ([]services.WebRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, definition FROM service_catalog ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []services.WebRecord{}
	for rows.Next() {
		var id, raw string
		if err := rows.Scan(&id, &raw); err != nil {
			return nil, err
		}
		var record services.WebRecord
		if err := json.Unmarshal([]byte(raw), &record); err != nil {
			return nil, err
		}
		record.ID = id
		out = append(out, record)
	}
	return out, rows.Err()
}
func (s *Server) compileWebServices(records []services.WebRecord) ([]services.Spec, error) {
	specs := []services.Spec{}
	for _, record := range records {
		spec, err := record.Spec(s.serviceProbes, false)
		if err != nil {
			return nil, err
		}
		specs = append(specs, spec)
	}
	return specs, s.services.CheckManaged(specs)
}

func (s *Server) listServiceProbes(w http.ResponseWriter, r *http.Request) {
	probes := s.serviceProbes
	if probes == nil {
		probes = []services.Probe{}
	}
	writeJSON(w, http.StatusOK, probes)
}

func (s *Server) saveWebService(w http.ResponseWriter, r *http.Request) {
	if s.services == nil {
		writeErrorMsg(w, 503, "service catalog unavailable")
		return
	}
	s.serviceCatalogMu.Lock()
	defer s.serviceCatalogMu.Unlock()
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	var record services.WebRecord
	if dec.Decode(&record) != nil || dec.Decode(new(any)) != io.EOF || record.ID != "" {
		writeErrorMsg(w, 400, "invalid catalog record")
		return
	}
	id := chi.URLParam(r, "id")
	create := r.Method == http.MethodPost
	if create {
		id = "web-" + uuid.NewString()
	}
	record.ID = id
	if _, err := record.Spec(s.serviceProbes, true); err != nil {
		writeErrorMsg(w, 400, "invalid catalog record or probe")
		return
	}
	if record.ConnectionID != "" {
		conns, err := s.connections.List(r.Context())
		if err != nil {
			s.writeError(w, 500, err)
			return
		}
		valid := false
		for _, c := range conns {
			if c.ID == record.ConnectionID && c.Type == "pve" {
				valid = true
				break
			}
		}
		if !valid {
			writeErrorMsg(w, 400, "invalid Proxmox connection")
			return
		}
	}
	records, err := s.webServices(r.Context())
	if err != nil {
		s.writeError(w, 500, err)
		return
	}
	if create {
		records = append(records, record)
	} else {
		found := false
		for i, v := range records {
			if v.ID == id {
				records[i] = record
				found = true
				break
			}
		}
		if !found {
			writeErrorMsg(w, 404, "web service not found")
			return
		}
	}
	managed, err := s.compileWebServices(records)
	if err != nil {
		writeErrorMsg(w, 400, "catalog limit or invalid record")
		return
	}
	raw, err := json.Marshal(record)
	if err != nil {
		s.writeError(w, 500, err)
		return
	}
	if create {
		_, err = s.db.ExecContext(r.Context(), `INSERT INTO service_catalog (id, definition) VALUES (?,?)`, id, string(raw))
	} else {
		_, err = s.db.ExecContext(r.Context(), `UPDATE service_catalog SET definition=? WHERE id=?`, string(raw), id)
	}
	if err != nil {
		s.writeError(w, 500, err)
		return
	}
	s.services.ReplaceManaged(managed)
	event := "service.edited"
	status := http.StatusOK
	if create {
		event = "service.created"
		status = http.StatusCreated
	}
	s.audit(r, event, "service", id)
	writeJSON(w, status, record)
}

func (s *Server) deleteWebService(w http.ResponseWriter, r *http.Request) {
	if s.services == nil {
		writeErrorMsg(w, 503, "service catalog unavailable")
		return
	}
	s.serviceCatalogMu.Lock()
	defer s.serviceCatalogMu.Unlock()
	id := chi.URLParam(r, "id")
	records, err := s.webServices(r.Context())
	if err != nil {
		s.writeError(w, 500, err)
		return
	}
	found := false
	out := records[:0]
	for _, v := range records {
		if v.ID == id {
			found = true
		} else {
			out = append(out, v)
		}
	}
	if !found {
		writeErrorMsg(w, 404, "web service not found")
		return
	}
	managed, err := s.compileWebServices(out)
	if err != nil {
		s.writeError(w, 500, err)
		return
	}
	if _, err = s.db.ExecContext(r.Context(), `DELETE FROM service_catalog WHERE id=?`, id); err != nil {
		s.writeError(w, 500, err)
		return
	}
	s.services.ReplaceManaged(managed)
	s.audit(r, "service.deleted", "service", id)
	w.WriteHeader(http.StatusNoContent)
}
