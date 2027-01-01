import { local, openable } from './address'

/** One control of a page, with what it takes to judge whether somebody has to agree. */
export type Control = {
  ref: number
  kind: string
  name: string
  /** It sends what a form holds. */
  submits: boolean
  /** It belongs to a form that only looks something up. */
  search: boolean
  /** Words can be written into it. */
  writes: boolean
  /** A password, a code or the number of a card. */
  secret: boolean
  disabled: boolean
  href?: string
  /** What lies above it. */
  covered?: string
}
/** How far an agent may go on a site. */
export const siteLevels = ['look', 'act'] as const
export type SiteLevel = (typeof siteLevels)[number]

/**
 * Words on a control that does something nobody can take back: it buys, sends, publishes, deletes or agrees.
 * A page can call its controls whatever it likes, so this catches what is honest and nothing else.
 */
const weighty = [
  /\b(?:buy|pay|order|purchase|check ?out|donate|bid|book|reserve|send|submit|post|publish|share|reply|delete|remove|erase|destroy|unsubscribe|subscribe|transfer|withdraw|confirm|agree|accept|sign up|register|join|apply|invite|approve|merge|deploy|install|authorize|grant|allow|revoke|reset)\b/i,
  /購入|注文|支払|決済|買う|課金|予約|申し?込|送信|送る|投稿|公開|共有|返信|削除|消去|解約|退会|登録|確定|確認する|同意|承諾|承認|許可|振込|送金|寄付|参加|招待|適用|実行|リセット/,
  /购买|購買|支付|付款|结账|結帳|下单|下單|订购|訂購|预订|預訂|发送|發送|提交|发布|發佈|发表|發表|分享|回复|回覆|删除|刪除|订阅|訂閱|注册|註冊|确认|確認|同意|接受|转账|轉帳|授权|授權/,
  /구매|결제|주문|예약|보내기|전송|제출|게시|공유|답장|삭제|구독|가입|등록|확인|동의|수락|송금|승인|허용/,
  /\b(?:comprar|pagar|pedir|pedido|reservar|enviar|publicar|compartir|compartilhar|responder|eliminar|borrar|excluir|apagar|suscribir\w*|assinar|registrar\w*|cadastrar|confirmar|aceptar|aceitar|transferir|autorizar|finalizar)\b/i,
  /(?:^|[^\p{L}])(?:acheter|payer|commander|réserver|envoyer|publier|partager|répondre|supprimer|effacer|résilier|abonner|inscrire|confirmer|accepter|valider|virer|autoriser)(?![\p{L}])/iu,
  /(?:^|[^\p{L}])(?:kaufen|bezahlen|zahlen|bestellen|buchen|reservieren|senden|absenden|abschicken|veröffentlichen|teilen|antworten|löschen|entfernen|stornieren|kündigen|abonnieren|registrieren|anmelden|bestätigen|akzeptieren|zustimmen|überweisen)(?![\p{L}])/iu
]
export type PageStep =
  | { kind: 'press'; control: Control; agree?: boolean }
  | { kind: 'fill'; control: Control }
  /** Enter does whatever the control that has the focus does with it. */
  | { kind: 'enter'; control?: Control; agree?: boolean }
  | { kind: 'attach' }

/** Why somebody has to agree to this one step, although the agent may use the site. */
export type Weight = 'send' | 'secret' | 'file'
export function weightOf(step: PageStep): Weight | undefined {
  if (step.kind === 'attach') return 'file'
  const { control } = step
  if (step.kind === 'fill') return control?.secret ? 'secret' : undefined
  if (step.agree) return 'send'
  if (!control) return step.kind === 'enter' ? 'send' : undefined
  if (control.search) return
  // Going to another page of the site only shows something.
  if (control.kind === 'link' && control.href) return
  if (step.kind === 'enter' && control.writes) return 'send'
  if (control.submits || weighty.some((x) => x.test(control.name))) return 'send'
}

/** Pages of this computer belong to the person's own work. Every other site is asked about. */
export const siteOf = (url: string) => (openable(url) && !local(url) ? new URL(url).origin : '')
export const covers = (given: SiteLevel | undefined, wanted: SiteLevel) =>
  given === 'act' || (given === 'look' && wanted === 'look')
