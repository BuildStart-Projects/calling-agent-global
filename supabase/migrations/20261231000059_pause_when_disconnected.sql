-- "WhatsApp was disconnected" gets a reason of its own, so connecting a number again brings the agent back. A pause the owner
-- chose ("user") stays until the owner resumes.
alter table public.agents drop constraint if exists agents_pause_reason_check;
alter table public.agents add constraint agents_pause_reason_check check (pause_reason in ('user','no_credits','admin','cycle_ended','disconnected'));

-- Until now a disconnect was saved as "user". Agents without a number are off because of that.
update public.agents set pause_reason = 'disconnected' where status = 'paused' and pause_reason = 'user' and wa_status = 'not_connected';
