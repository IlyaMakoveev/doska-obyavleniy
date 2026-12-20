create extension if not exists pg_trgm;
create table profiles(
 id uuid primary key default gen_random_uuid(), email text unique not null, password text not null,
 name text not null, verified boolean not null default false, role text not null default 'user' check(role in ('user','moderator','admin')),
 blocked_until timestamptz, avatar text, contact text not null default '', anonymous boolean default false, created timestamptz default now());
create table sessions(token text primary key, uid uuid references profiles on delete cascade, kind text not null, expires timestamptz not null);
create index sessions_user on sessions(uid);
create table limits(key text primary key, hits int default 1, until_at timestamptz not null);
create table categories(slug text primary key, name text not null unique,parent text references categories, position int default 0,active boolean default true,check(parent<>slug));
create table templates(slug text primary key, name text not null, active boolean default true);
create table settings(id int primary key check(id=1), review boolean default true, max_posts int default 50, max_mb int default 6, days int default 30, new_limit int default 5);
insert into settings(id) values(1);
create table assets(id text primary key, owner uuid references profiles, path text unique not null, title text not null, category text not null, tags text default '', source text, license text, sticker boolean default false, active boolean default true,position int default 0, created timestamptz default now());
alter table profiles add foreign key(avatar) references assets;
create table announcements(
 id uuid primary key, author uuid references profiles not null,category text references categories not null,
 title text not null, filename text not null, description text not null,tags text not null,price numeric(12,2) check(price>=0),currency text not null, anonymous boolean not null, contact text not null,
 template text references templates not null, design_config jsonb not null, status text not null check(status in ('draft','pending_review','published','rejected','archived','expired','removed')),
 reason text default '', sold boolean default false,version int default 1,
 created timestamptz default now(),updated timestamptz default now(),published timestamptz, expires timestamptz, deleted timestamptz);
create index wall on announcements(status,published desc,id);
create index own_posts on announcements(author,status);
create index categories_posts on announcements(category,status);
create index search_posts on announcements using gin ((title||' '||description||' '||tags) gin_trgm_ops);
create table images(post uuid references announcements on delete cascade,asset text references assets,position int check(position between 0 and 6),crop jsonb not null,primary key(post,position));
create index asset_posts on images(asset);
create table favorites(uid uuid references profiles,post uuid references announcements,created timestamptz default now(),primary key(uid,post));
create index likes on favorites(post);
create table views(post uuid references announcements,visitor text,day date default current_date,primary key(post,visitor,day));
create table reports(id uuid primary key default gen_random_uuid(),post uuid references announcements,uid uuid references profiles,reason text not null,created timestamptz default now(),resolved timestamptz,resolver uuid references profiles);
create unique index open_report on reports(post,uid) where resolved is null;
create table audit(id bigint generated always as identity primary key,actor uuid references profiles, action text,target text,reason text,created timestamptz default now());
create view moderation_logs as select * from audit where action like 'moderate.%';
create function actor() returns uuid language sql stable as $$ select nullif(current_setting('app.uid',true),'')::uuid $$;
create function level() returns text language sql stable as $$ select role from profiles where id=actor() and verified and (blocked_until is null or blocked_until<=now()) $$;
create function staff() returns boolean language sql stable as $$ select coalesce(level() in ('admin','moderator'),false) $$;
create function protect_role() returns trigger language plpgsql as $$
begin
 if current_user='fvt_app' and (level() is distinct from 'admin' or old.id=actor()) then raise insufficient_privilege; end if;
 return new;
end $$;
create trigger guard before update of role,blocked_until on profiles for each row execute function protect_role();
create function protect_post() returns trigger language plpgsql as $$
begin
 if current_user='fvt_app' and not staff() and new.status='published' and (select review from settings) then
 if tg_op='INSERT' or old.status<>'published' or (to_jsonb(new)-array['updated','expires','version'])<>(to_jsonb(old)-array['updated','expires','version']) then raise insufficient_privilege; end if;
 end if;
 return new;
end $$;
create trigger guard before insert or update on announcements for each row execute function protect_post();
grant usage on schema public to fvt_app;
grant select,insert,update,delete on sessions,limits,images,favorites to fvt_app;
grant select,insert on views,audit to fvt_app;
grant select on moderation_logs to fvt_app;
grant select,update on profiles,templates,settings to fvt_app;
grant insert(email,name,password) on profiles to fvt_app;
grant select,insert,update on announcements,reports,categories,assets to fvt_app;
alter table announcements enable row level security;
create policy read_post on announcements for select using ((status='published' and expires>now()) or actor()=author or staff());
create policy add_post on announcements for insert with check(author=actor() and level() is not null);
create policy edit_post on announcements for update using ((author=actor() and deleted is null and level() is not null) or staff()) with check(author=actor() or staff());
alter table images enable row level security;
create policy read_images on images for select using(exists(select 1 from announcements where id=post));
create policy write_images on images for all using(exists(select 1 from announcements where id=post and author=actor())) with check(exists(select 1 from announcements where id=post and author=actor()) and exists(select 1 from assets where id=asset and active and (owner is null or owner=actor())));
alter table favorites enable row level security;
create policy my_favs on favorites for all using(actor()=uid);
create function likes(pid uuid) returns int language sql stable security definer set search_path=public,pg_temp as $$ select count(*)::int from favorites where post=pid $$;
alter table reports enable row level security;
create policy make_report on reports for insert with check(uid=actor());
create policy review_reports on reports for all using(staff());
alter table audit enable row level security;
create policy admin_log on audit for all using(staff());
alter table assets enable row level security;
create policy view_files on assets for select using(owner is null or owner=actor() or staff() or exists(select 1 from images where asset=assets.id) or exists(select 1 from profiles where avatar=assets.id and id=actor()));
create policy add_file on assets for insert with check(owner=actor() or level()='admin');
create policy edit_files on assets for update using(level()='admin');
do $$ declare t text; begin foreach t in array array['settings','templates','categories'] loop
 execute format('alter table %I enable row level security',t);
 execute format('create policy readable on %I for select using(true)',t);
 execute format('create policy configurable on %I for all using(level()=''admin'')',t);
end loop; end $$;
