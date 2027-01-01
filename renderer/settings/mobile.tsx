import { useEffect, useState } from 'react'
import { ShieldAlert, Smartphone } from 'lucide-react'
import qr from 'qrcode-generator'
import type { Reply, Request } from '../../shared/ipc'
import type { Run } from '../../shared/model'
import { locale, tr } from '../i18n'
import { ago } from '../sidebar/state'
import { Group, Row } from './parts'

export function Mobile({ run }: { run: Run }) {
  const [data, setData] = useState<Reply<'mobile'>>()
  const [host, setHost] = useState('')
  const change = async (mode: Request<'mobile'>['mode'], value?: string) =>
    setData(await run('mobile', { mode, value }))
  useEffect(() => {
    void change('get')
    const timer = setInterval(() => void change('get'), 3000)
    return () => clearInterval(timer)
  }, [])
  let image = ''
  if (data?.url) {
    const code = qr(0, 'M')
    code.addData(data.url)
    code.make()
    image = code.createDataURL(5)
  }
  const on = !!data?.endpoint
  return (
    <>
      <p className="notice">
        <ShieldAlert />
        {tr('mobileCare')}
      </p>
      <Group>
        <Row label={tr('mobileOn')} help={on ? data.endpoint : tr('mobileOnHelp')} icon={<Smartphone />}>
          {!on && !!data && data.hosts.length > 1 && (
            <select aria-label={tr('network')} onChange={(e) => setHost(e.target.value)}>
              {data.hosts.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          )}
          <input
            type="checkbox"
            role="switch"
            data-id="mobileOn"
            aria-label={tr('mobileOn')}
            checked={on}
            disabled={!data || (!on && !data.hosts.length)}
            onChange={() => (on ? change('off') : change('on', host || data?.hosts[0]))}
          />
        </Row>
        {data && !on && !data.hosts.length && <p className="groupEmpty">{tr('noNetwork')}</p>}
      </Group>
      {on && (
        <Group title={tr('pairNew')} help={tr('pairHelp')}>
          <div className="pairing">
            {image ? (
              <img src={image} alt={tr('pair')} />
            ) : (
              <button className="primary" data-id="pair" onClick={() => change('pair')}>
                {tr('pair')}
              </button>
            )}
            <div>
              <small>{tr('fingerprint')}</small>
              <code>{data.fingerprint}</code>
            </div>
          </div>
        </Group>
      )}
      {on && data.devices.length > 0 && (
        <Group title={`${tr('devices')} ${data.devices.length}`}>
          {data.devices.map((device) => (
            <Row
              key={device.id}
              label={(device.name || tr('mobile')) + ' · ' + device.address}
              help={
                Date.now() - device.seen < 45000
                  ? tr('deviceLinked')
                  : tr('deviceSeen').replace('{time}', ago(device.seen, Date.now(), locale))
              }
              icon={<Smartphone />}
            >
              <button onClick={() => change('revoke', device.id)}>{tr('revoke')}</button>
            </Row>
          ))}
        </Group>
      )}
    </>
  )
}
