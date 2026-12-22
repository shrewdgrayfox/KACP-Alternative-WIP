update public.profiles
set standing = 'outstanding'
where standing is distinct from 'outstanding';
