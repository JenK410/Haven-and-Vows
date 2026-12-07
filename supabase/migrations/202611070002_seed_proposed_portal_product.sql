-- Proposed introductory launch amount; the later pricing migration adds a $129 regular price.
-- Keep this product unpublished until the application, terms, checkout and fulfillment are live.
insert into public.portal_products (
  product_key, name, description, price_amount, currency_code,
  billing_type, access_days_after_event, is_published
)
values (
  'complete-wedding-planning-portal',
  'Haven & Vows — Complete Wedding Planning Portal',
  'Proposed introductory one-time wedding planning workspace license. Do not sell until the portal and purchase flow are implemented and tested.',
  99.00, 'USD', 'one_time', 90, false
)
on conflict (product_key) do nothing;
