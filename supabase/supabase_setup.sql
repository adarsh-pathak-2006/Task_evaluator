-- Profiles table
create table profiles (
  id uuid primary key,
  email text,
  name text,
  role text
);

-- Tasks table
create table tasks (
  id text primary key,
  name text,
  platform text,
  deadline timestamptz,
  checklist jsonb,
  candidate_id uuid,
  candidate_name text,
  candidate_gmail text,
  manager_id uuid,
  task_status text,
  submission_time timestamptz,
  is_late boolean,
  screenshot_url text
);

-- Enable RLS
alter table profiles enable row level security;
alter table tasks enable row level security;