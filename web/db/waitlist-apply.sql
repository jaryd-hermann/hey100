-- htg.chat apply flow: each step of the landing-page modal saves onto the applicant's row.
alter table waitlist
  add column if not exists revenue_band text,
  add column if not exists phone text,
  add column if not exists social text,
  add column if not exists social_platform text,
  add column if not exists source text,
  add column if not exists applied_at timestamptz;
