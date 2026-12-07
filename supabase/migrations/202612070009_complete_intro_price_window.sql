-- A finite launch offer keeps the $99 introduction distinct from the $129 standard price.
update public.portal_products
set promotion_enabled=true,
    promotion_starts_at='2026-12-07 00:00:00 America/Chicago'::timestamptz,
    promotion_ends_at='2027-01-06 23:59:59 America/Chicago'::timestamptz,
    updated_at=now()
where product_key='complete-wedding-planning-portal';
