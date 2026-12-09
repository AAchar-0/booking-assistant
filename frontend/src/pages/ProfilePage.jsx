import { useAuth } from '../auth.jsx';
import { go } from '../context.js';
import { Spinner } from '../ui.jsx';

export default function ProfilePage() {
  const { user, ready, logout } = useAuth();
  if (!ready) return <Spinner />;
  if (!user) return <section><h1>Profile</h1><p><a className="button" href="#/login?next=%2Fprofile">Log in</a> or create an account.</p></section>;
  const role = { OWNER: 'Owner', ADMIN: 'Staff', CUSTOMER: 'Customer' }[user.role] ?? 'Customer';
  return (
    <section className="narrow">
      <h1>Profile</h1>
      <div className="panel">
        <p><strong>{user.fullName}</strong></p>
        <p className="muted">{user.email}</p>
        <p>{role}</p>
      </div>
      <p className="btn-row">
        <a className="button" href="#/mine">My bookings</a>
        <button type="button" className="button alt" onClick={() => { logout(); go('/'); }}>Log out</button>
      </p>
    </section>
  );
}
