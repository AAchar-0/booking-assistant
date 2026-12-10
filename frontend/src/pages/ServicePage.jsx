// One service on its own page: all its pictures and videos (swipe, with a counter), the words, the price, and the buttons for your role.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { go } from '../context.js';
import { formatMoney } from '../format.js';
import { Notice, Spinner, errorText } from '../ui.jsx';
import Icon from '../icons.jsx';
import Carousel from '../components/Carousel.jsx';
import { ServiceActions } from '../components/ServiceCard.jsx';

export default function ServicePage({ params }) {
  const [service, setService] = useState(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    setService(undefined);
    api('/services').then((r) => setService(r.services.find((s) => s.id === Number(params.id)) ?? null)).catch((e) => setError(errorText(e)));
  }, [params.id]);
  if (error) return <Notice kind="error">{error}</Notice>;
  if (service === undefined) return <Spinner />;
  if (service === null) return <section><h1>Service not found</h1><p><a href="#/">Back to the services</a></p></section>;
  return (
    <section className="service-page">
      <p><button type="button" className="icon-button" aria-label="Back" onClick={() => (window.history.length > 1 ? window.history.back() : go('/'))}><Icon name="left" size={24} /></button></p>
      <Carousel media={service.media} name={service.name} />
      <h1>{service.name}</h1>
      {service.description && <p>{service.description}</p>}
      <p className="muted">{service.showMinutes ? `${service.durationMinutes} minutes · ` : ''}{formatMoney(service.priceCents, service.currency)}</p>
      {service.linkUrl && <p><a href={service.linkUrl} rel="noopener noreferrer" target="_blank">{service.linkText || 'More information'}</a></p>}
      <ServiceActions service={service} />
    </section>
  );
}
