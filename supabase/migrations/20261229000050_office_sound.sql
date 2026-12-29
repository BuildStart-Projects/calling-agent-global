-- A soft office sound behind the agent on calls. Off unless the owner switches it on; only used for local workspaces.
-- Before the edge functions and the dashboard: both read this column.
alter table public.channel_configs add column if not exists office_sound boolean not null default false;
grant select (office_sound), update (office_sound) on public.channel_configs to authenticated;
