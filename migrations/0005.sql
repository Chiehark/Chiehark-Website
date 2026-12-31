-- Resolve alternate slugs and published groups without scanning unrelated entries.
CREATE INDEX ck_visible_group ON ec_posts(coalesce(translation_group,id))
 WHERE status='published' AND deleted_at IS NULL;
