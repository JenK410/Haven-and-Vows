-- From the supplied master specification: $149 is a proposed, editable price.
-- Keep this product unpublished until the application, terms, checkout and fulfillment are live.
insert into public.portal_products (
  product_key, name, description, price_amount, currency_code,
  billing_type, access_days_after_event, is_published
)
values (
  'complete-wedding-planning-portal',
  'Haven & Vows — Complete Wedding Planning Portal',
  'Proposed one-time wedding planning workspace product. Do not sell until the portal and purchase flow are implemented and tested.',
  149.00, 'USD', 'one_time', 90, false
)
on conflict (product_key) do nothing;
