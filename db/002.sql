-- Avoid a circular policy dependency between media visibility and attachment writes.
create function may_attach(asset_id text) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from assets where id=asset_id and active and (owner is null or owner=actor()))
$$;
alter policy write_images on images with check(exists(select 1 from announcements where id=post and author=actor()) and may_attach(asset));
