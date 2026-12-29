-- MySQL 8, local development only. Never select accounts, storage keys or URL query strings.
START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY;
-- Retain the actual junction rows. Also look up explicitly referenced legacy
-- definitions so we can distinguish an unlinked record from a deleted one.
WITH scene_trees AS (
  SELECT IF(JSON_VALID(JSON_UNQUOTE(data)), JSON_UNQUOTE(data), '{}') AS tree FROM verse LIMIT 18446744073709551615
), required AS (
  SELECT meta_id FROM verse_meta
  UNION
  SELECT COALESCE(j.meta_id, j.old_id, j.nested_id)
    FROM scene_trees s, JSON_TABLE(CAST(s.tree AS JSON), '$.children.modules[*]' COLUMNS(
      meta_id INT PATH '$.parameters.meta_id', old_id INT PATH '$.parameters.id', nested_id INT PATH '$.parameters.meta.id')) AS j
  UNION
  SELECT COALESCE(j.meta_id, j.old_id, j.nested_id)
    FROM scene_trees s, JSON_TABLE(COALESCE(JSON_EXTRACT(s.tree,'$.children'),JSON_EXTRACT(s.tree,'$.chieldren')), '$.metas[*]' COLUMNS(
      meta_id INT PATH '$.parameters.meta_id', old_id INT PATH '$.parameters.id', nested_id INT PATH '$.parameters.meta.id')) AS j
)
SELECT JSON_OBJECT('kind','verse','id',v.id,'uuid',v.uuid,'name',v.name,'data',v.data,
 'lua',vc.lua,'js',length(trim(vc.js))>0,'blocks',vc.blockly REGEXP '"type"[[:space:]]*:',
 'workspace',IF(COALESCE(TRIM(vc.lua),'')='' AND vc.blockly REGEXP '"type"[[:space:]]*:', vc.blockly, NULL))
 FROM verse v LEFT JOIN verse_code vc ON vc.verse_id=v.id
UNION ALL
SELECT JSON_OBJECT('kind','meta','id',m.id,'uuid',m.uuid,'data',m.data,'events',m.events,'prefab',m.prefab,
 'info',IF(m.prefab<>0,m.info,NULL),
 'lua',mc.lua,'js',length(trim(mc.js))>0,'blocks',mc.blockly REGEXP '"type"[[:space:]]*:',
 'workspace',IF(COALESCE(TRIM(mc.lua),'')='' AND mc.blockly REGEXP '"type"[[:space:]]*:', mc.blockly, NULL))
 FROM meta m LEFT JOIN meta_code mc ON mc.meta_id=m.id WHERE m.id IN (SELECT meta_id FROM required)
UNION ALL
SELECT JSON_OBJECT('kind','vm','verse',verse_id,'meta',meta_id) FROM verse_meta
UNION ALL
SELECT JSON_OBJECT('kind','mr','meta',mr.meta_id,'resource',mr.resource_id)
 FROM meta_resource mr WHERE mr.meta_id IN (SELECT meta_id FROM required)
UNION ALL
SELECT JSON_OBJECT('kind','resource','id',r.id,'type',r.type,'info',r.info,
 'file',JSON_OBJECT('md5',f.md5,'size',f.size,'type',f.type,
 'url',SUBSTRING_INDEX(SUBSTRING_INDEX(f.url,'?',1),'#',1),'signed',f.url LIKE '%?%'))
 FROM resource r LEFT JOIN file f ON f.id=r.file_id WHERE EXISTS(
 SELECT 1 FROM meta_resource mr JOIN required vm ON vm.meta_id=mr.meta_id WHERE mr.resource_id=r.id);
ROLLBACK;
