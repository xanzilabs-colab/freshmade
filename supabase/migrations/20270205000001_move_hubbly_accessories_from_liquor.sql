update public.shop_catalogue_categories as smoking_accessories
set department_id = hubbly_department.id,
    name = 'Hubbly & Smoking Accessories',
    slug = 'hubbly-smoking-accessories',
    sort_order = 30,
    is_active = true,
    updated_at = now()
from public.shop_catalogue_departments as liquor_department,
     public.shop_catalogue_departments as hubbly_department
where smoking_accessories.department_id = liquor_department.id
  and liquor_department.name = 'Wine, Beer & Spirits (18+)'
  and smoking_accessories.slug = 'smoking-accessories'
  and hubbly_department.name = 'Vapes & Nicotine (18+)';
