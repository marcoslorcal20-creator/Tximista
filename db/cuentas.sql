-- Cuentas de Tximista en Supabase: una fila por persona, y solo su dueño puede verla o cambiarla.
create table public.datos (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 65536)
);
alter table public.datos enable row level security;
revoke all on public.datos from anon, authenticated;
grant select, insert, update, delete on public.datos to authenticated;
create policy "ver lo mio" on public.datos for select to authenticated using ((select auth.uid()) = user_id);
create policy "crear lo mio" on public.datos for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "cambiar lo mio" on public.datos for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "borrar lo mio" on public.datos for delete to authenticated using ((select auth.uid()) = user_id);

-- Borra la cuenta entera de quien la llama (sus datos caen con ella)
create function public.borrar_cuenta() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke execute on function public.borrar_cuenta() from public, anon;
grant execute on function public.borrar_cuenta() to authenticated;
