/**
 * 不當字詞: words that may not go into anything other players see (App Store guideline 1.2 asks for a filter,
 * besides 檢舉 and 封鎖). Used by api/action.ts on names, 球局, messages, 賽事刊登, cards, shoes and courts.
 * Kept to slurs, sexual solicitation, threats and the crudest insults: ordinary trash talk goes through,
 * and 檢舉 covers the rest. Mind words that hide inside harmless ones (異性交往, 路口交通, 這支那麼…).
 */

/** Chinese: looked for with spaces and separators taken out, so 約 砲 and 約.砲 count too. */
const CHINESE = [
  // insults and slurs
  /[幹干操草肏]你(媽|娘|老師|祖宗|全家)/, /[幹干]恁(娘|老師)/, /駛你娘/, /肏/, /[雞機]掰/, /[雞鷄]巴/, /賤(人|貨|女人)/, /婊子|臭婊|破麻/,
  /智障/, /黑鬼/, /尼哥/, /死(支那|番仔|同性戀|娘炮|娘砲)/, /支那(人|豬|狗|賤)/,
  // threats
  /殺你全家|殺死你|(你|妳)全家(死光|去死)|去自殺/,
  // sex
  /約[炮砲]/, /援交|外送茶|賣淫|性服務|妓女/, /強[姦奸]|輪[姦奸]|迷[姦奸]/, /肛交|裸照|打手槍/,
  /(?<!異|兩|男|女|個|同)性交(?!往|流|情|誼|談|友|接|換|通|集|易)/, /(?<![路出入門巷港])口交(?!叉|通|接|會|流|給|錢|貨|談|界|代|換|易|由)/, /(?<![a-z])a片(?!段)/,
]

/** English: whole words only. */
const ENGLISH = /(?<![a-z])(nigg(er|a)s?|fag(got)?s?|retard(ed|s)?|cunts?|whores?|sluts?|motherfuck(er|ers|ing)?|fuck\s*(you|u)|kill\s*yourself|kys|rap(e|ed|ist)|porn(hub)?|blowjobs?)(?![a-z])/

/** Whether a text holds one of them. */
export function hasBadWords(text: string): boolean {
  const t = text.normalize('NFKC').toLowerCase().replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
  if (ENGLISH.test(t.replace(/[_.\-*]+/g, ' '))) return true
  const joined = t.replace(/[\s_.\-*·•~|/]+/g, '')
  return CHINESE.some((re) => re.test(joined))
}
