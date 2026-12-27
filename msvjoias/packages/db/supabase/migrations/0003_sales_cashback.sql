alter table public.orders add column if not exists customer_cpf text;
alter table public.orders add column if not exists cashback_amount numeric not null default 0;
alter table public.orders add column if not exists conversation_id text;
alter table public.orders add column if not exists meta_event_status text not null default 'pending';
alter table public.orders add column if not exists meta_event_id text;

create table if not exists public.customer_cashback_history (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  order_id uuid not null references public.orders(id),
  transaction_type text not null default 'purchase_credit',
  amount numeric not null check (amount >= 0),
  balance_after numeric not null,
  description text,
  created_at timestamptz not null default now()
);
create unique index if not exists customer_cashback_order_unique on public.customer_cashback_history(order_id, transaction_type);
create index if not exists customer_cashback_customer_idx on public.customer_cashback_history(customer_id, created_at desc);

create or replace function public.register_chat_sale(
  p_customer_name text, p_customer_phone text, p_customer_cpf text,
  p_product_id uuid, p_product_name text, p_product_sku text,
  p_total_price numeric, p_conversation_id text, p_assigned_to text
) returns public.orders language plpgsql security definer set search_path = public as $$
declare v_customer customers; v_order orders; v_cashback numeric;
begin
  if coalesce(trim(p_customer_name), '') = '' then raise exception 'Nome do cliente é obrigatório'; end if;
  if coalesce(trim(p_customer_cpf), '') = '' then raise exception 'CPF é obrigatório'; end if;
  if p_total_price is null or p_total_price <= 0 then raise exception 'Valor deve ser maior que zero'; end if;
  select * into v_customer from customers where whatsapp = p_customer_phone limit 1 for update;
  if v_customer.id is null then
    insert into customers(name, whatsapp, cpf, wallet_balance, total_orders, total_purchases)
    values(trim(p_customer_name), nullif(trim(p_customer_phone), ''), regexp_replace(p_customer_cpf, '\D', '', 'g'), 0, 0, 0) returning * into v_customer;
  else
    update customers set name=trim(p_customer_name), cpf=regexp_replace(p_customer_cpf, '\D', '', 'g'), updated_at=now() where id=v_customer.id returning * into v_customer;
  end if;
  v_cashback := round(p_total_price * 0.05, 2);
  insert into orders(product_id, customer_phone, customer_name, customer_cpf, quantity, unit_price, total_price, cashback_amount, status, source, selected_name, selected_sku, paid_at, conversation_id, assigned_to, meta_event_status)
  values(p_product_id, p_customer_phone, trim(p_customer_name), regexp_replace(p_customer_cpf, '\D', '', 'g'), 1, p_total_price, p_total_price, v_cashback, 'paid', 'chat_manual', p_product_name, p_product_sku, now(), p_conversation_id, p_assigned_to, 'pending') returning * into v_order;
  update customers set wallet_balance=coalesce(wallet_balance,0)+v_cashback, total_orders=coalesce(total_orders,0)+1, total_purchases=coalesce(total_purchases,0)+p_total_price, updated_at=now() where id=v_customer.id returning * into v_customer;
  insert into customer_cashback_history(customer_id, order_id, amount, balance_after, description) values(v_customer.id, v_order.id, v_cashback, v_customer.wallet_balance, 'Cashback de 5% da compra ' || coalesce(p_product_name, 'Produto'));
  return v_order;
end $$;
revoke all on function public.register_chat_sale(text,text,text,uuid,text,text,numeric,text,text) from public, anon, authenticated;
grant execute on function public.register_chat_sale(text,text,text,uuid,text,text,numeric,text,text) to service_role;
