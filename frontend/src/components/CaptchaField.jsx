// The picture check (letters in a picture, with a "new picture" button). Used by log in, sign up and the save buttons.
// Every picture works once, so the hook gets a fresh one after each try: call refresh() after a submit.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useConfig } from '../context.js';
import Icon from '../icons.jsx';

export function useCaptcha() {
  const config = useConfig();
  const [picture, setPicture] = useState(null);       // { id, svg }
  const [answer, setAnswer] = useState('');
  const [problem, setProblem] = useState('');
  const refresh = useCallback(() => {
    if (!config.captcha) return;
    setAnswer(''); setProblem('');
    api('/auth/captcha').then(setPicture).catch((e) => setProblem(e.message));
  }, [config.captcha]);
  useEffect(refresh, [refresh]);
  return {
    enabled: config.captcha, picture, answer, setAnswer, problem, refresh,
    ready: !config.captcha || !!picture,
    proof: config.captcha ? { captchaId: picture?.id, captchaAnswer: answer.trim() } : {},
  };
}

export default function CaptchaField({ captcha, label = 'Type the letters you see' }) {
  if (!captcha.enabled) return null;
  return (
    <div className="captcha">
      <span className="field-label">{label}</span>
      <div className="captcha-row">
        {captcha.picture
          ? <img className="captcha-image" alt="Picture with letters" width="160" height="60" src={`data:image/svg+xml;utf8,${encodeURIComponent(captcha.picture.svg)}`} />
          : <span className="muted">{captcha.problem || 'Loading picture...'}</span>}
        <button type="button" className="icon-button" aria-label="Show a new picture" onClick={captcha.refresh}><Icon name="refresh" size={20} /></button>
      </div>
      <input required autoComplete="off" autoCapitalize="none" spellCheck="false" maxLength="8" value={captcha.answer}
        onChange={(e) => captcha.setAnswer(e.target.value)} aria-label="Letters in the picture" />
    </div>
  );
}
