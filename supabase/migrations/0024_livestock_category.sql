insert into public.categories (slug, name, emoji, sort_order, is_active)
values ('livestock', 'Livestock', '🐔', 5, true)
on conflict (slug) do update
set name = excluded.name,
    emoji = excluded.emoji,
    sort_order = excluded.sort_order,
    is_active = true;
