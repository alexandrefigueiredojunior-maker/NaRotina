create or replace function private.normalize_public_phone(p_phone text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select case
    when pg_catalog.length(local_digits) = 11
      and pg_catalog.substr(local_digits, 3, 1) = '9'
      then pg_catalog.substr(local_digits, 1, 2) || pg_catalog.substr(local_digits, 4)
    else local_digits
  end
  from (
    select case
      when pg_catalog.length(digits) in (12, 13)
        and pg_catalog.left(digits, 2) = '55'
        then pg_catalog.substr(digits, 3)
      else digits
    end as local_digits
    from (
      select pg_catalog.regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as digits
    ) normalized
  ) normalized_local;
$function$;
