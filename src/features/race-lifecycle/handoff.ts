// No event ID, version, or credentials. Only a new GET can start a live subscription.
export const handoffFrame = 'event: handoff\ndata: {"waiting":true}\n\n';
export const reconnectFrame = "event: reconnect\ndata: {}\n\n";
