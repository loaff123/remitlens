// Fictional merchant batches. Amounts are signed net cents.
export const demo = {
  lag: 3,
  cap: 2,
  checks: [],
  deposits: [
    ['P-301', '2026-06-03', 'Store', 5000],
    ['P-302', '2026-06-04', 'Store', 8500],
    ['P-303', '2026-06-05', 'Web', 4750],
    ['P-304', '2026-06-06', 'Web', 7200],
    ['P-305', '2026-06-07', 'Web', 4850],
  ],
  entries: [
    ['Sale-A', '2026-06-03', 'Store', 5000],
    ['Sale-B', '2026-06-01', 'Store', 3200],
    ['Sale-C', '2026-06-01', 'Store', 1800],
    ['Sale-D', '2026-06-04', 'Store', 3500],
    ['Sale-E', '2026-06-04', 'Web', 5500],
    ['Sale-F', '2026-06-04', 'Web', 5500],
    ['Refund-G', '2026-06-05', 'Web', -750],
    ['Sale-H', '2026-06-05', 'Web', 1700],
    ['Sale-I', '2026-06-06', 'Web', 5500],
    ['Refund-J', '2026-06-07', 'Web', -650],
  ],
}
export const conflict = {
  lag: 2,
  cap: 2,
  checks: [],
  deposits: [
    ['Fri', '2026-07-03', 'Market', 8000],
    ['Sat', '2026-07-04', 'Market', 5000],
    ['Sun', '2026-07-05', 'Market', 5000],
  ],
  entries: [
    ['Ticket-A', '2026-07-03', 'Market', 5000],
    ['Ticket-B', '2026-07-03', 'Market', 3000],
    ['Ticket-C', '2026-07-04', 'Market', 5000],
  ],
}
export const offset = {
  lag: 0,
  cap: 3,
  checks: [],
  deposits: [['Bank', '2026-05-12', 'Desk', 9900]],
  entries: [
    ['Card', '2026-05-12', 'Desk', 9900],
    ['Extra', '2026-05-12', 'Desk', 2000],
    ['Return', '2026-05-12', 'Desk', -2000],
  ],
}
