-- +goose Up
CREATE TABLE service_catalog (
    id TEXT PRIMARY KEY,
    definition TEXT NOT NULL
);
-- +goose Down
DROP TABLE service_catalog;
