// Everything about one booking. The demo line comes from the server (it is empty when the studio turns the demo notice off).
import { useConfig } from '../context.js';
import { formatDateTime } from '../format.js';

export default function BookingDetail({ booking: b, admin = false }) {
  const config = useConfig();
  return (
    <div className="detail">
      <h3>{b.serviceName}</h3>
      <p>{formatDateTime(b.startsAt, config.timezone)} ({config.timezone})</p>
      <p className="muted">With {b.staffName}</p>
      {admin && <p>Customer: {b.customerName} <span className="muted small">{b.customerEmail}</span></p>}
      {b.notes && <p>Note: {b.notes}</p>}
      <p><span className={`badge badge-${b.status.toLowerCase()}`}>{b.status.replace('_', ' ')}</span></p>
      {!admin && b.demoNotice && <p className="demo-line">{b.demoNotice}</p>}
    </div>
  );
}
