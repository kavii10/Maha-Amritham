-- Migration 008: Safe cascade delete RPC for customers
CREATE OR REPLACE FUNCTION public.delete_customer_cascade(p_customer_id UUID)
RETURNS VOID AS $$
BEGIN
  IF NOT public.is_authorized_user() THEN
    RAISE EXCEPTION 'Not authorized to delete customers.';
  END IF;

  DELETE FROM public.payment_allocations
  WHERE payment_id IN (SELECT id FROM public.payments WHERE customer_id = p_customer_id)
     OR invoice_id IN (SELECT id FROM public.monthly_invoices WHERE customer_id = p_customer_id);

  DELETE FROM public.payments WHERE customer_id = p_customer_id;
  DELETE FROM public.monthly_invoices WHERE customer_id = p_customer_id;
  DELETE FROM public.customer_holidays WHERE customer_id = p_customer_id;
  DELETE FROM public.daily_entries WHERE customer_id = p_customer_id;
  DELETE FROM public.customers WHERE id = p_customer_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.delete_customer_cascade(UUID) TO authenticated;
