export function summarize(records) { return records.reduce((result, item) => { result.count += 1; result.total += item.amount; return result; }, { count: 0, total: 0 }); }
