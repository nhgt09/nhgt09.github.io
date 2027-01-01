const types = new Set(['single', 'true_false', 'short']);

export function parseExamJson(source) {
  let doc;
  try { doc = JSON.parse(source); }
  catch { throw new Error('Tệp không đúng định dạng JSON.'); }
  if (!doc || doc.schema_version !== 1 || !Array.isArray(doc.questions) ||
      !doc.questions.length || doc.questions.length > 200) {
    throw new Error('JSON cần schema_version 1 và từ 1 đến 200 câu hỏi.');
  }
  doc.questions = doc.questions.map((q, index) => {
    const fail = () => { throw new Error('Câu ' + (index + 1) + ' có cấu trúc không hợp lệ.'); };
    if (!q || !types.has(q.type) || typeof q.text !== 'string') fail();
    if (q.type === 'short') {
      if (!Array.isArray(q.answers) || q.answers.some(x => typeof x !== 'string')) fail();
      q.tolerance = Number(q.tolerance ?? 0);
      if (!Number.isFinite(q.tolerance) || q.tolerance < 0) fail();
    } else {
      const key = q.type === 'single' ? 'options' : 'items';
      const items = q[key];
      if (!Array.isArray(items) || items.length < 2 || items.length > 8 ||
          items.some(x => !x || typeof x.id !== 'string' || typeof x.text !== 'string') ||
          new Set(items.map(x => x.id)).size !== items.length) fail();
      if (q.type === 'single' && !items.some(x => x.id === q.answer)) fail();
      if (q.type === 'true_false') {
        if (items.some(x => typeof x.answer !== 'boolean')) fail();
        q.scoring ??= { mode: 'per_item' };
        if (!['per_item', 'tiered'].includes(q.scoring.mode)) fail();
        if (q.scoring.mode === 'tiered' && (!Array.isArray(q.scoring.table) ||
            q.scoring.table.length !== items.length || q.scoring.table.some(x => !Number.isFinite(x) || x < 0 || x > 1))) fail();
      }
    }
    if (q.weight != null && (!Number.isFinite(Number(q.weight)) || Number(q.weight) <= 0)) fail();
    return q;
  });
  if (doc.title != null && typeof doc.title !== 'string') throw new Error('Tên đề phải là chuỗi văn bản.');
  if (doc.description != null && typeof doc.description !== 'string') throw new Error('Mô tả phải là chuỗi văn bản.');
  for (const key of ['open_at', 'close_at']) {
    if (doc[key] && !Number.isFinite(Date.parse(doc[key]))) throw new Error('Thời gian trong JSON không hợp lệ.');
  }
  return doc;
}
