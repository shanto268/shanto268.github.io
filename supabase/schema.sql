-- Shared qubit for sadmanahmedshanto.com
-- One row holds the qubit's complex amplitudes |psi> = a|0> + b|1> and the public counters.
-- Clients can read it and call apply_gate(). Nothing else is writable from the browser.

-- 1. Tables -------------------------------------------------------------------

create table if not exists public.qubit_state (
  id            smallint primary key default 1 check (id = 1),
  a_re          double precision not null default 1,
  a_im          double precision not null default 0,
  b_re          double precision not null default 0,
  b_im          double precision not null default 0,
  rotations     bigint      not null default 0,   -- gates applied (X, Y, Z, H, S, T)
  measurements  bigint      not null default 0,
  visitors      bigint      not null default 0,   -- distinct client ids that applied anything
  seq           bigint      not null default 0,   -- bumps on every change, lets clients order updates
  last_gate     text        check (last_gate in ('X','Y','Z','H','S','T','M')),
  last_outcome  smallint    check (last_outcome in (0, 1)),
  updated_at    timestamptz not null default now(),
  win_start     timestamptz not null default now(),  -- site-wide rate limit window
  win_count     integer     not null default 0
);

comment on table public.qubit_state is 'Single shared qubit shown on the home page. Written only through apply_gate().';

create table if not exists public.qubit_visitors (
  client_id   uuid primary key,              -- random id from the visitor's localStorage, not tied to a person
  first_seen  timestamptz not null default now(),
  win_start   timestamptz not null default now(),  -- per-client rate limit window
  win_count   integer     not null default 0
);

comment on table public.qubit_visitors is 'Anonymous client ids for the visitor counter and rate limiting. Not readable from the browser.';

insert into public.qubit_state (id) values (1) on conflict (id) do nothing;

-- 2. Row level security and grants ---------------------------------------------

alter table public.qubit_state    enable row level security;
alter table public.qubit_visitors enable row level security;

revoke all on table public.qubit_state    from anon, authenticated;
revoke all on table public.qubit_visitors from anon, authenticated;
grant select on table public.qubit_state to anon;

drop policy if exists "qubit state is public" on public.qubit_state;
create policy "qubit state is public"
  on public.qubit_state
  for select
  to anon
  using (true);

-- qubit_visitors has RLS on and no policies, so the browser can't read or write it.

-- 3. apply_gate ------------------------------------------------------------------
-- Validates the gate, applies it under a row lock, handles Measure with a server-side
-- random collapse, records the visitor and rate-limits.
-- When a limit is hit it returns the current state unchanged (same seq) instead of
-- raising, so the browser doesn't log failed requests.

create or replace function public.apply_gate(gate text, client_id uuid)
returns public.qubit_state
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  per_client_max  constant integer  := 6;                       -- gates per client per window
  per_client_win  constant interval := interval '2 seconds';
  site_max        constant integer  := 40;                      -- gates site-wide per window
  site_win        constant interval := interval '1 second';
  r               constant double precision := 1 / sqrt(2::double precision);

  g        text := upper(trim(gate));
  s        public.qubit_state;
  v        public.qubit_visitors;
  is_new   boolean := false;
  ar double precision; ai double precision; br double precision; bi double precision;
  nar double precision; nai double precision; nbr double precision; nbi double precision;
  n  double precision;
  outcome smallint := null;
begin
  if g is null or g not in ('X','Y','Z','H','S','T','M') then
    raise exception 'unknown gate' using errcode = '22023';
  end if;
  if apply_gate.client_id is null then
    raise exception 'client_id is required' using errcode = '22023';
  end if;

  -- Serialize every call on the single state row.
  select * into s from public.qubit_state where id = 1 for update;

  -- Site-wide limit (also caps how fast fresh client ids can be minted).
  if now() - s.win_start > site_win then
    s.win_start := now();
    s.win_count := 0;
  end if;
  if s.win_count >= site_max then
    return s;
  end if;

  -- Per-client limit.
  insert into public.qubit_visitors as qv (client_id)
  values (apply_gate.client_id)
  on conflict on constraint qubit_visitors_pkey do nothing;
  is_new := found;

  select * into v from public.qubit_visitors qv where qv.client_id = apply_gate.client_id for update;
  if now() - v.win_start > per_client_win then
    v.win_start := now();
    v.win_count := 0;
  end if;
  if v.win_count >= per_client_max then
    return s;
  end if;
  update public.qubit_visitors qv
     set win_start = v.win_start, win_count = v.win_count + 1
   where qv.client_id = apply_gate.client_id;

  ar := s.a_re; ai := s.a_im; br := s.b_re; bi := s.b_im;

  case g
    when 'X' then nar := br;  nai := bi;  nbr := ar;  nbi := ai;            -- [[0,1],[1,0]]
    when 'Y' then nar := bi;  nai := -br; nbr := -ai; nbi := ar;            -- [[0,-i],[i,0]]
    when 'Z' then nar := ar;  nai := ai;  nbr := -br; nbi := -bi;           -- [[1,0],[0,-1]]
    when 'H' then nar := r * (ar + br); nai := r * (ai + bi);               -- (1/sqrt2)[[1,1],[1,-1]]
                  nbr := r * (ar - br); nbi := r * (ai - bi);
    when 'S' then nar := ar;  nai := ai;  nbr := -bi; nbi := br;            -- [[1,0],[0,i]]
    when 'T' then nar := ar;  nai := ai;                                    -- [[1,0],[0,e^{i pi/4}]]
                  nbr := r * (br - bi); nbi := r * (br + bi);
    when 'M' then
      if random() < (br * br + bi * bi) then
        outcome := 1; nar := 0; nai := 0; nbr := 1; nbi := 0;
      else
        outcome := 0; nar := 1; nai := 0; nbr := 0; nbi := 0;
      end if;
  end case;

  -- Renormalize so rounding never drifts the state off the sphere.
  n := sqrt(nar * nar + nai * nai + nbr * nbr + nbi * nbi);
  if n < 1e-12 then
    nar := 1; nai := 0; nbr := 0; nbi := 0;
  else
    nar := nar / n; nai := nai / n; nbr := nbr / n; nbi := nbi / n;
  end if;

  update public.qubit_state q
     set a_re = nar, a_im = nai, b_re = nbr, b_im = nbi,
         rotations    = q.rotations    + (case when g = 'M' then 0 else 1 end),
         measurements = q.measurements + (case when g = 'M' then 1 else 0 end),
         visitors     = q.visitors     + (case when is_new then 1 else 0 end),
         seq          = q.seq + 1,
         last_gate    = g,
         last_outcome = outcome,
         updated_at   = now(),
         win_start    = s.win_start,
         win_count    = s.win_count + 1
   where q.id = 1
  returning q.* into s;

  return s;
end;
$$;

comment on function public.apply_gate(text, uuid) is 'Apply X, Y, Z, H, S, T or M (measure) to the shared qubit. Rate limited per client and site-wide.';

revoke all on function public.apply_gate(text, uuid) from public, anon, authenticated;
grant execute on function public.apply_gate(text, uuid) to anon;

-- 4. Realtime --------------------------------------------------------------------
-- Clients subscribe to UPDATE events on this row with postgres_changes.
-- (The cursor wavepackets use Realtime broadcast and presence only and need no SQL.)

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'qubit_state'
  ) then
    alter publication supabase_realtime add table public.qubit_state;
  end if;
end;
$$;

-- 5. Project settings applied through the Management API (not SQL) ------------------
-- auth: disable_signup = true, anonymous sign-ins off
-- PostgREST: exposed schemas = public only
