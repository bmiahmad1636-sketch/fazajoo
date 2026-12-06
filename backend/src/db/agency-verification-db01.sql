-- Fazajoo DB01
-- Agency verification request schema.
-- Based on the existing local PostgreSQL schema.
-- Apply once using a single transaction.
-- Never drop or replace an existing table.

CREATE TABLE public.agency_verification_requests (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    agency_name VARCHAR(200) NOT NULL,
    responsible_name VARCHAR(200) NOT NULL,
    city VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NOT NULL,
    address TEXT NOT NULL,
    national_code VARCHAR(20) NOT NULL,
    license_number VARCHAR(100) NOT NULL,
    national_card_front TEXT,
    national_card_back TEXT,
    business_license TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT agency_verification_requests_pkey
        PRIMARY KEY (id),

    CONSTRAINT agency_verification_requests_user_id_fkey
        FOREIGN KEY (user_id)
        REFERENCES public.users(id)
        ON DELETE CASCADE
);
