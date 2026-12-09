update public.support_categories
set name = case slug
  when 'c_rider' then 'Driver behaviour'
  when 'v_rider' then 'Driver late or did not arrive'
end
where slug in ('c_rider', 'v_rider');
