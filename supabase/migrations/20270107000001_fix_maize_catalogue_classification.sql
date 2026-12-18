update public.shop_catalogue_products product
set department_id = maize.id,
    category_id = case
      when product.name ~* '(^|[^[:alnum:]])brown([^[:alnum:]]|$)' then brown.id
      when product.name ~* '(^|[^[:alnum:]])white([^[:alnum:]]|$)' then white.id
      else null
    end
from public.shop_catalogue_departments maize
left join public.shop_catalogue_categories brown
  on brown.department_id = maize.id and lower(brown.name) = 'brown'
left join public.shop_catalogue_categories white
  on white.department_id = maize.id and lower(white.name) = 'white'
where lower(maize.name) = 'maize'
  and product.name ~* '(^|[^[:alnum:]])(maize([[:space:]-]*meal)?|mealie([[:space:]-]*meal)?|mielie([[:space:]-]*meal)?)([^[:alnum:]]|$)'
  and product.name !~* '(^|[^[:alnum:]])(bread|loaf|roll|bun)([^[:alnum:]]|$)';
