-- Migration 006: Make customer phone and address optional in schema
ALTER TABLE public.customers
  ALTER COLUMN phone DROP NOT NULL,
  ALTER COLUMN address DROP NOT NULL;
