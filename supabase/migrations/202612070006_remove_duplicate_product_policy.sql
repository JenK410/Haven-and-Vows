-- The existing portal_products_admin_manage policy already grants admin updates.
drop policy if exists portal_products_admin_update on public.portal_products;
