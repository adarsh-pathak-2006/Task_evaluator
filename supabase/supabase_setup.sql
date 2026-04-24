-- ═══════════════════════════════════════════════
-- Task Evaluation System — Supabase Schema Setup
-- Paste this entire file into your Supabase SQL Editor and click Run
-- ═══════════════════════════════════════════════

-- ── PROFILES TABLE ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS profiles (
  id        UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  name      TEXT NOT NULL,
  email     TEXT NOT NULL UNIQUE,
  role      TEXT NOT NULL CHECK (role IN ('manager', 'candidate')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view all profiles"
  ON profiles FOR SELECT TO authenticated USING (true);

CREATE POLICY "Users can insert their own profile"
  ON profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update their own profile"
  ON profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

-- ── TASKS TABLE ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tasks (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  platform            TEXT NOT NULL,
  deadline            TIMESTAMPTZ NOT NULL,
  checklist           JSONB NOT NULL DEFAULT '[]',
  candidate_id        UUID REFERENCES profiles(id),
  candidate_name      TEXT NOT NULL,
  candidate_gmail     TEXT NOT NULL,
  manager_id          UUID REFERENCES profiles(id) NOT NULL,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  task_status         TEXT NOT NULL DEFAULT 'Pending',
  submission_time     TIMESTAMPTZ,
  is_late             BOOLEAN,
  screenshot_url      TEXT,
  candidate_check     JSONB,
  candidate_notes     TEXT,
  candidate_deduction INTEGER,
  manager_check       JSONB,
  manager_notes       TEXT,
  manager_deduction   INTEGER
);

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;

-- Managers: full control over their own tasks
CREATE POLICY "Managers can view their tasks"
  ON tasks FOR SELECT TO authenticated USING (manager_id = auth.uid());

CREATE POLICY "Managers can create tasks"
  ON tasks FOR INSERT TO authenticated WITH CHECK (manager_id = auth.uid());

CREATE POLICY "Managers can update their tasks"
  ON tasks FOR UPDATE TO authenticated USING (manager_id = auth.uid());

CREATE POLICY "Managers can delete their tasks"
  ON tasks FOR DELETE TO authenticated USING (manager_id = auth.uid());

-- Candidates: view and update tasks assigned to them
CREATE POLICY "Candidates can view assigned tasks"
  ON tasks FOR SELECT TO authenticated
  USING (
    candidate_id = auth.uid() OR
    candidate_gmail = (SELECT email FROM profiles WHERE id = auth.uid())
  );

CREATE POLICY "Candidates can update assigned tasks"
  ON tasks FOR UPDATE TO authenticated
  USING (
    candidate_id = auth.uid() OR
    candidate_gmail = (SELECT email FROM profiles WHERE id = auth.uid())
  );

-- ── STORAGE BUCKET ────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public)
VALUES ('screenshots', 'screenshots', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Authenticated users can upload screenshots"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'screenshots');

CREATE POLICY "Public can view screenshots"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'screenshots');

CREATE POLICY "Users can replace screenshots"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'screenshots');

CREATE POLICY "Users can delete screenshots"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'screenshots');
