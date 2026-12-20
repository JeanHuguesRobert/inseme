export function mailDispatchPresentation(text) {
  if (typeof text !== "string" || text.length > 1024) return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    !value ||
    Object.keys(value).length !== 4 ||
    value.profile !== "cop.mail-dispatch/v1" ||
    typeof value.thread !== "string" ||
    typeof value.route !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.thread) ||
    !/^[0-9a-f]{64}$/.test(value.route) ||
    typeof value.receipt !== "string" ||
    !/^read:[A-Za-z0-9._-]{1,70}$/.test(value.receipt)
  )
    return null;
  return { thread: value.thread, route: value.route, receipt: value.receipt };
}

export function mailThreadLink(thread, section = "thread") {
  if (
    typeof thread !== "string" ||
    !/^[0-9a-f]{64}$/.test(thread) ||
    !["thread", "route", "receipt"].includes(section)
  )
    return null;
  return "/cop/agent/mail?thread=" + thread + "#" + section;
}
