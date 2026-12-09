-- One picture or video per service can be marked as its poster (the cover customers see in the list).
ALTER TABLE service_media ADD COLUMN poster BOOLEAN NOT NULL DEFAULT false;
