<?php
/**
 * Plugin Name: ZFX DeepL Keys
 * Description: TranslatePress + DeepL: пул API-ключів з автоматичною ротацією (Налаштування → DeepL ключі), перевірка ключів перед додаванням, сповіщення в Telegram і на пошту, коли всі ключі вичерпано або заблоковано, і захист від зависання сайту. Замінює старий mu-плагін «ZFX DeepL guard».
 * Version: 3.4
 * Author: Claude 16.11.26
 *
 * 3.4 (29.12.26): REST для порталу zewex.tools (тільки адміністратор, Application Password):
 *   GET  /wp-json/zfx-deepl/v1/state[?check=1] — список ключів і їхній стан;
 *   POST /wp-json/zfx-deepl/v1/keys  {keys:[…]} — замінити список (нові ключі перевіряються, відхилені DeepL не додаються);
 *   POST /wp-json/zfx-deepl/v1/probe {keys:[…]} — перевірити ключі в DeepL, нічого не зберігаючи.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! class_exists( 'ZFX_DeepL_Keys' ) ) :

final class ZFX_DeepL_Keys {

	const OPT_KEYS   = 'zfx_deepl_keys';
	const OPT_STATE  = 'zfx_deepl_state';
	const OPT_MAIL   = 'zfx_deepl_emails';
	const OPT_ALERT  = 'zfx_deepl_alert';
	const OPT_TG     = 'zfx_deepl_tg';
	const OPT_SCHED  = 'zfx_deepl_sched';
	const OPT_REPORT = 'zfx_deepl_report';
	const CRON       = 'zfx_deepl_tick';
	const LOW        = 2;     // Стільки робочих ключів або менше — «потрібна заміна».
	const FAKE_KEY   = '00000000-0000-0000-0000-000000000000:fx';
	const T_NOTICE   = 'zfx_deepl_notice';
	const ALERT_GAP  = 43200; // Не частіше одного листа на 12 год, поки ключі не запрацюють.
	const T_LANGS    = 'zfx_deepl_langs_';
	const T_PAUSE    = 'zfx_deepl_pause_';
	const PAGE       = 'zfx-deepl-keys';
	const RECHECK    = 21600; // 6 год: через стільки вичерпаний ключ перевіряється знову.
	const BAD_KEY    = 86400; // 24 год для недійсного ключа.
	const MAX_TRIES  = 3;     // Скільки ключів пробуємо в межах одного запиту.

	/** Захист від рекурсії: наші власні запити до DeepL не перехоплюємо. */
	private static $busy = false;

	/** Тест заміни: тимчасовий список ключів (у базу не пишеться) і журнал кроків. */
	private static $override = null;
	private static $sim      = false;
	private static $trace    = array();

	public static function init() {
		add_filter( 'pre_http_request', array( __CLASS__, 'intercept' ), 5, 3 );
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_post_zfx_deepl_save', array( __CLASS__, 'handle_save' ) );
		add_action( 'admin_post_zfx_deepl_check', array( __CLASS__, 'handle_check' ) );
		add_action( 'admin_post_zfx_deepl_reset', array( __CLASS__, 'handle_reset' ) );
		add_action( 'admin_post_zfx_deepl_mail', array( __CLASS__, 'handle_mail' ) );
		add_action( 'admin_post_zfx_deepl_testmail', array( __CLASS__, 'handle_testmail' ) );
		add_action( 'admin_post_zfx_deepl_tg', array( __CLASS__, 'handle_tg' ) );
		add_action( 'admin_post_zfx_deepl_tgfind', array( __CLASS__, 'handle_tgfind' ) );
		add_action( 'admin_post_zfx_deepl_tgtest', array( __CLASS__, 'handle_tgtest' ) );
		add_action( 'admin_post_zfx_deepl_sched', array( __CLASS__, 'handle_sched' ) );
		add_action( 'admin_post_zfx_deepl_demo', array( __CLASS__, 'handle_demo' ) );
		add_action( 'admin_post_zfx_deepl_rotate', array( __CLASS__, 'handle_rotate' ) );
		add_action( 'admin_post_zfx_deepl_export', array( __CLASS__, 'handle_export' ) );
		add_action( 'init', array( __CLASS__, 'boot' ) );
		add_action( 'rest_api_init', array( __CLASS__, 'rest' ) );
		add_action( self::CRON, array( __CLASS__, 'tick' ) );
		add_action( 'admin_notices', array( __CLASS__, 'old_guard_notice' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), array( __CLASS__, 'action_links' ) );
	}

	/* ------------------------------------------------------------------ *
	 *  Пошта
	 * ------------------------------------------------------------------ */

	public static function emails() {
		$list = get_option( self::OPT_MAIL, array() );
		return is_array( $list ) ? array_values( $list ) : array();
	}

	public static function parse_emails( $text ) {
		$out = array();
		foreach ( preg_split( '/[\s,;]+/', (string) $text ) as $mail ) {
			$mail = sanitize_email( trim( $mail ) );
			if ( $mail && is_email( $mail ) && ! in_array( $mail, $out, true ) ) {
				$out[] = $mail;
			}
			if ( count( $out ) >= 2 ) {
				break;
			}
		}
		return $out;
	}

	private static function site_name() {
		return (string) wp_parse_url( home_url(), PHP_URL_HOST );
	}

	private static function status_lines() {
		$labels = self::labels();
		$state  = self::state();
		$lines  = array();
		foreach ( self::keys() as $i => $key ) {
			$row     = isset( $state[ self::id( $key ) ] ) ? $state[ self::id( $key ) ] : array();
			$status  = isset( $row['status'] ) ? $row['status'] : 'new';
			$lines[] = ( $i + 1 ) . '. ' . self::mask( $key ) . ' — ' . ( isset( $labels[ $status ] ) ? $labels[ $status ] : $status );
		}
		return implode( "\n", $lines );
	}

	/** Лист «робочих ключів не залишилось». Повторюється не частіше ніж раз на 12 год. */
	private static function notify_all_dead() {
		$last = (int) get_option( self::OPT_ALERT, 0 );
		if ( $last && ( time() - $last ) < self::ALERT_GAP ) {
			return false;
		}
		update_option( self::OPT_ALERT, time(), false );
		$site = self::site_name();
		$head = "На сайті {$site} усі ключі DeepL вичерпали ліміт або заблоковані. Автоматичний переклад зупинено, доки не з'явиться робочий ключ.";
		$tail = 'Додати нові ключі: ' . admin_url( 'options-general.php?page=' . self::PAGE );
		$sent = false;
		if ( self::tg_ready() ) {
			$res  = self::tg_send( self::fire_text( self::counts() ) );
			$sent = $res['ok'];
		}
		$to = self::emails();
		if ( $to ) {
			$subject = '[' . $site . '] DeepL: робочих ключів не залишилось';
			$body    = $head . "\n\nСтан ключів:\n" . self::status_lines() . "\n\n" . $tail . "\n\n"
				. 'Вичерпані ключі плагін перевіряє повторно кожні 6 годин і повертає в роботу автоматично.';
			$sent    = (bool) wp_mail( $to, $subject, $body ) || $sent;
		}
		return $sent;
	}

	/* ------------------------------------------------------------------ *
	 *  Telegram
	 * ------------------------------------------------------------------ */

	public static function tg() {
		$tg = get_option( self::OPT_TG, array() );
		$tg = is_array( $tg ) ? $tg : array();
		return array(
			'token' => isset( $tg['token'] ) ? (string) $tg['token'] : '',
			'chats' => isset( $tg['chats'] ) && is_array( $tg['chats'] ) ? array_values( $tg['chats'] ) : array(),
		);
	}

	private static function tg_ready() {
		$tg = self::tg();
		return $tg['token'] && $tg['chats'];
	}

	public static function parse_token( $text ) {
		$text = trim( (string) $text );
		return preg_match( '/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/', $text ) ? $text : '';
	}

	public static function parse_chats( $text ) {
		$out = array();
		foreach ( preg_split( '/[\s,;]+/', (string) $text ) as $chat ) {
			$chat = trim( $chat );
			if ( preg_match( '/^(-?\d{4,20}|@[A-Za-z0-9_]{4,40})$/', $chat ) && ! in_array( $chat, $out, true ) ) {
				$out[] = $chat;
			}
			if ( count( $out ) >= 3 ) {
				break;
			}
		}
		return $out;
	}

	private static function tg_call( $method, $body = array() ) {
		$tg   = self::tg();
		$resp = wp_remote_post(
			'https://api.telegram.org/bot' . $tg['token'] . '/' . $method,
			array( 'timeout' => 8, 'body' => $body )
		);
		if ( is_wp_error( $resp ) ) {
			return array( 'ok' => false, 'error' => $resp->get_error_message(), 'result' => null );
		}
		$data = json_decode( wp_remote_retrieve_body( $resp ), true );
		if ( is_array( $data ) && ! empty( $data['ok'] ) ) {
			return array( 'ok' => true, 'error' => '', 'result' => isset( $data['result'] ) ? $data['result'] : null );
		}
		$error = is_array( $data ) && isset( $data['description'] ) ? $data['description'] : 'HTTP ' . (int) wp_remote_retrieve_response_code( $resp );
		return array( 'ok' => false, 'error' => $error, 'result' => null );
	}

	/** Надсилає текст у всі збережені чати. ok = дійшло хоча б в один. */
	public static function tg_send( $text ) {
		$tg     = self::tg();
		$ok     = false;
		$errors = array();
		foreach ( $tg['chats'] as $chat ) {
			$res = self::tg_call( 'sendMessage', array( 'chat_id' => $chat, 'text' => $text, 'disable_web_page_preview' => 'true' ) );
			if ( $res['ok'] ) {
				$ok = true;
			} else {
				$errors[] = $chat . ': ' . $res['error'];
			}
		}
		return array( 'ok' => $ok, 'error' => implode( '; ', $errors ) );
	}

	/* ------------------------------------------------------------------ *
	 *  Сховище
	 * ------------------------------------------------------------------ */

	public static function keys() {
		if ( is_array( self::$override ) ) {
			return self::$override;
		}
		$keys = get_option( self::OPT_KEYS, array() );
		return is_array( $keys ) ? array_values( $keys ) : array();
	}

	/* ------------------------------------------------------------------ *
	 *  Звіти, розклад, вшиті налаштування
	 * ------------------------------------------------------------------ */

	/** Перший запуск на новому сайті: беремо бота, чати й розклад із config.php, якщо він є в архіві. */
	public static function boot() {
		if ( false === get_option( self::OPT_TG, false ) ) {
			$file = __DIR__ . '/config.php';
			$cfg  = file_exists( $file ) ? include $file : null;
			if ( is_array( $cfg ) ) {
				update_option(
					self::OPT_TG,
					array(
						'token' => self::parse_token( isset( $cfg['token'] ) ? $cfg['token'] : '' ),
						'chats' => self::parse_chats( implode( ',', isset( $cfg['chats'] ) ? (array) $cfg['chats'] : array() ) ),
					),
					false
				);
				if ( isset( $cfg['sched'] ) && is_array( $cfg['sched'] ) ) {
					update_option( self::OPT_SCHED, $cfg['sched'], false );
				}
			}
		}
		if ( ! wp_next_scheduled( self::CRON ) ) {
			wp_schedule_event( time() + 300, 'hourly', self::CRON );
		}
	}

	public static function deactivate() {
		wp_clear_scheduled_hook( self::CRON );
	}

	public static function sched() {
		$s    = get_option( self::OPT_SCHED, array() );
		$days = array();
		foreach ( isset( $s['days'] ) && is_array( $s['days'] ) ? $s['days'] : array( 3 ) as $d ) {
			$d = (int) $d;
			if ( $d >= 1 && $d <= 7 && ! in_array( $d, $days, true ) ) {
				$days[] = $d;
			}
		}
		$hour = isset( $s['hour'] ) ? max( 0, min( 23, (int) $s['hour'] ) ) : 9;
		return array( 'days' => $days, 'hour' => $hour );
	}

	public static function counts() {
		$state = self::state();
		$c     = array( 'total' => 0, 'ok' => 0, 'quota' => 0, 'invalid' => 0, 'error' => 0 );
		foreach ( self::keys() as $key ) {
			$row    = isset( $state[ self::id( $key ) ] ) ? $state[ self::id( $key ) ] : array();
			$status = isset( $row['status'] ) ? $row['status'] : 'new';
			$c['total']++;
			if ( 'ok' === $status || 'new' === $status ) {
				$c['ok']++;
			} elseif ( isset( $c[ $status ] ) ) {
				$c[ $status ]++;
			}
		}
		return $c;
	}

	private static function verdict( $c ) {
		if ( 0 === $c['ok'] ) {
			return '🔥 Потрібна заміна ЗАРАЗ: робочих ключів немає.';
		}
		if ( $c['invalid'] > 0 ) {
			return '⚠️ Потрібна заміна: заблокованих ключів — ' . $c['invalid'] . '.';
		}
		if ( $c['ok'] <= self::LOW ) {
			return '⚠️ Потрібна заміна: робочих залишилось мало.';
		}
		return '✅ Заміна не потрібна.';
	}

	/** Короткий плановий звіт. $prev — скільки робочих було в попередньому звіті. */
	public static function report_text( $c, $prev = null, $test = false ) {
		$text = ( $test ? "🧪 ТЕСТ — так виглядає плановий звіт\n\n" : '' )
			. '📊 ' . self::site_name() . " · DeepL\n"
			. 'Робочих ключів: ' . $c['ok'] . ' з ' . $c['total'];
		if ( null !== $prev ) {
			$text .= ' (було ' . (int) $prev . ')';
		}
		$text .= "\nВичерпано: " . $c['quota'] . ' · Заблоковано: ' . $c['invalid'];
		if ( $c['error'] ) {
			$text .= ' · Не перевірено: ' . $c['error'];
		}
		return $text . "\n" . self::verdict( $c );
	}

	public static function fire_text( $c, $test = false ) {
		return ( $test ? "🧪 ТЕСТ — так виглядає сповіщення, коли впали всі ключі. Насправді ключі працюють.\n\n" : '' )
			. '🔥 ' . self::site_name() . ": робочих ключів DeepL не залишилось\n"
			. 'Робочих: 0 з ' . $c['total'] . ' · Вичерпано: ' . $c['quota'] . ' · Заблоковано: ' . $c['invalid'] . "\n"
			. "Переклад зупинено. Додайте нові ключі:\n" . admin_url( 'options-general.php?page=' . self::PAGE );
	}

	/** Сповіщення про заміну: які ключі випали і на який перейшли. */
	public static function switch_text( $dropped, $to, $c, $test = false ) {
		$why   = array( 'quota' => 'вичерпав ліміт', 'invalid' => 'заблоковано (403)' );
		$lines = array();
		foreach ( $dropped as $d ) {
			$lines[] = 'Ключ ' . $d['label'] . ' — ' . ( isset( $why[ $d['status'] ] ) ? $why[ $d['status'] ] : $d['status'] );
		}
		$text = ( $test ? "🧪 ТЕСТ — так виглядає сповіщення про заміну ключа\n\n" : '' )
			. '🔁 ' . self::site_name() . ": заміна ключа DeepL\n"
			. implode( "\n", $lines ) . "\n"
			. 'Перейшли на ключ ' . $to . "\n"
			. 'Робочих ключів: ' . $c['ok'] . ' з ' . $c['total'];
		if ( $c['ok'] <= self::LOW || $c['invalid'] > 0 ) {
			$text .= "\n" . self::verdict( $c );
		}
		return $text;
	}

	private static function label( $key ) {
		if ( self::FAKE_KEY === $key ) {
			return 'тестовий (несправжній)';
		}
		$i = array_search( $key, (array) get_option( self::OPT_KEYS, array() ), true );
		return '№' . ( false === $i ? '?' : $i + 1 ) . ' (' . self::mask( $key ) . ')';
	}

	/** Щогодинна перевірка: чи настав час планового звіту. */
	public static function tick() {
		$s = self::sched();
		if ( ! self::tg_ready() || ! self::keys() || ! $s['days'] ) {
			return;
		}
		$today = wp_date( 'Y-m-d' );
		$rep   = get_option( self::OPT_REPORT, array() );
		$rep   = is_array( $rep ) ? $rep : array();
		if ( ! in_array( (int) wp_date( 'N' ), $s['days'], true ) || (int) wp_date( 'G' ) < $s['hour'] || ( isset( $rep['date'] ) && $rep['date'] === $today ) ) {
			return;
		}
		foreach ( self::keys() as $key ) {
			self::check_usage( $key );
		}
		$c = self::counts();
		update_option( self::OPT_REPORT, array( 'date' => $today, 'ok' => $c['ok'] ), false );
		self::tg_send( self::report_text( $c, isset( $rep['ok'] ) ? $rep['ok'] : null ) );
	}

	private static function state() {
		$state = get_option( self::OPT_STATE, array() );
		return is_array( $state ) ? $state : array();
	}

	private static function save_state( $state ) {
		update_option( self::OPT_STATE, $state, false );
	}

	private static function id( $key ) {
		return md5( $key );
	}

	private static function mark( $key, $status, $ttl = 0, $extra = array() ) {
		$state = self::state();
		$id    = self::id( $key );
		$row   = isset( $state[ $id ] ) && is_array( $state[ $id ] ) ? $state[ $id ] : array();
		$row['status']  = $status;
		$row['until']   = $ttl ? time() + $ttl : 0;
		$row['checked'] = time();
		$state[ $id ]   = array_merge( $row, $extra );
		self::save_state( $state );
	}

	private static function touch_ok( $key ) {
		$state = self::state();
		$id    = self::id( $key );
		$row   = isset( $state[ $id ] ) ? $state[ $id ] : array();
		$fresh = isset( $row['last_ok'] ) && ( time() - (int) $row['last_ok'] ) < 600;
		if ( $fresh && isset( $row['status'] ) && 'ok' === $row['status'] ) {
			return; // Не пишемо в базу на кожен запит.
		}
		$row['status']  = 'ok';
		$row['until']   = 0;
		$row['last_ok'] = time();
		$state[ $id ]   = $row;
		self::save_state( $state );
		if ( get_option( self::OPT_ALERT, 0 ) ) {
			delete_option( self::OPT_ALERT ); // Ключ знову працює — наступний збій знову надішле лист.
		}
	}

	/* ------------------------------------------------------------------ *
	 *  Вибір ключа
	 * ------------------------------------------------------------------ */

	/**
	 * Перший робочий ключ зі списку. Ключ, у якого сплив термін блокування,
	 * спершу перевіряється через /v2/usage (це не витрачає символи).
	 */
	private static function active_key( $keys, $skip = array() ) {
		$state = self::state();
		foreach ( $keys as $key ) {
			$id = self::id( $key );
			if ( in_array( $id, $skip, true ) ) {
				continue;
			}
			$row    = isset( $state[ $id ] ) ? $state[ $id ] : array();
			$status = isset( $row['status'] ) ? $row['status'] : 'new';
			if ( 'ok' === $status || 'new' === $status ) {
				return $key;
			}
			$until = isset( $row['until'] ) ? (int) $row['until'] : 0;
			if ( $until > time() ) {
				continue;
			}
			if ( 'ok' === self::check_usage( $key ) ) {
				return $key;
			}
		}
		return null;
	}

	/** Запит /v2/usage для ключа; оновлює стан і повертає статус. */
	public static function check_usage( $key ) {
		$resp = self::raw(
			self::base( $key ) . '/v2/usage',
			array(
				'method'  => 'GET',
				'timeout' => 8,
				'headers' => array( 'Authorization' => 'DeepL-Auth-Key ' . $key ),
			)
		);
		if ( is_wp_error( $resp ) ) {
			// Мережева помилка — не чіпаємо статус надовго, спробуємо за 10 хв.
			self::mark( $key, 'error', 600, array( 'note' => $resp->get_error_message() ) );
			return 'error';
		}
		$code = (int) wp_remote_retrieve_response_code( $resp );
		if ( 200 === $code ) {
			$data  = json_decode( wp_remote_retrieve_body( $resp ), true );
			$count = isset( $data['character_count'] ) ? (int) $data['character_count'] : 0;
			$limit = isset( $data['character_limit'] ) ? (int) $data['character_limit'] : 0;
			$extra = array( 'count' => $count, 'limit' => $limit, 'note' => '' );
			if ( $limit > 0 && $count >= $limit ) {
				self::mark( $key, 'quota', self::RECHECK, $extra );
				return 'quota';
			}
			self::mark( $key, 'ok', 0, $extra );
			return 'ok';
		}
		if ( 403 === $code ) {
			self::mark( $key, 'invalid', self::BAD_KEY, array( 'note' => 'HTTP 403' ) );
			return 'invalid';
		}
		if ( 456 === $code ) {
			self::mark( $key, 'quota', self::RECHECK, array( 'note' => 'HTTP 456' ) );
			return 'quota';
		}
		self::mark( $key, 'error', 600, array( 'note' => 'HTTP ' . $code ) );
		return 'error';
	}

	/* ------------------------------------------------------------------ *
	 *  Перехоплення запитів до DeepL
	 * ------------------------------------------------------------------ */

	public static function intercept( $pre, $args, $url ) {
		if ( self::$busy || false !== $pre ) {
			return $pre;
		}
		$host = strtolower( (string) wp_parse_url( $url, PHP_URL_HOST ) );
		if ( 'api-free.deepl.com' !== $host && 'api.deepl.com' !== $host ) {
			return $pre;
		}
		$path = (string) wp_parse_url( $url, PHP_URL_PATH );
		$keys = self::keys();

		if ( false !== strpos( $path, '/languages' ) ) {
			return self::languages( $url, $args, $keys );
		}

		$is_translate = ( false !== strpos( $path, '/translate' ) );

		if ( ! $keys ) {
			return self::single_key_mode( $url, $args, $is_translate );
		}

		// Коротка пауза після 429 (забагато запитів за секунду) — тільки для перекладу.
		if ( $is_translate && get_transient( self::T_PAUSE . 'rate' ) ) {
			return self::fake( 429, 'ZFX DeepL guard: short pause after HTTP 429' );
		}

		$skip    = array();
		$last    = null;
		$dropped = array();
		for ( $i = 0; $i < self::MAX_TRIES; $i++ ) {
			$key = self::active_key( $keys, $skip );
			if ( null === $key ) {
				break;
			}
			$resp = self::raw( self::swap_host( $url, $key ), self::with_key( $args, $key ) );
			if ( is_wp_error( $resp ) ) {
				return $resp;
			}
			$code = (int) wp_remote_retrieve_response_code( $resp );
			if ( 456 === $code ) {
				self::mark( $key, 'quota', self::RECHECK, array( 'note' => 'HTTP 456' ) );
				$skip[]    = self::id( $key );
				$last      = $resp;
				$dropped[] = array( 'label' => self::label( $key ), 'status' => 'quota', 'code' => 456 );
				continue;
			}
			if ( 403 === $code ) {
				self::mark( $key, 'invalid', self::BAD_KEY, array( 'note' => 'HTTP 403' ) );
				$skip[]    = self::id( $key );
				$last      = $resp;
				$dropped[] = array( 'label' => self::label( $key ), 'status' => 'invalid', 'code' => 403 );
				continue;
			}
			if ( 429 === $code && $is_translate ) {
				set_transient( self::T_PAUSE . 'rate', 1, 60 );
			}
			if ( $code >= 200 && $code < 300 ) {
				self::touch_ok( $key );
			}
			if ( self::$sim ) {
				self::$trace = array( 'dropped' => $dropped, 'to' => self::label( $key ), 'code' => $code );
			} elseif ( $dropped && $code >= 200 && $code < 300 && self::tg_ready() ) {
				self::tg_send( self::switch_text( $dropped, self::label( $key ), self::counts() ) );
			}
			return $resp;
		}
		if ( self::$sim ) {
			self::$trace = array( 'dropped' => $dropped, 'to' => '', 'code' => 0 );
			return $last ? $last : self::fake( 456, 'no keys' );
		}

		// Робочих ключів немає: відповідаємо миттєво, без звернення до DeepL,
		// щоб сторінки сайту не чекали на таймаут.
		self::notify_all_dead();
		return $last ? $last : self::fake( 456, 'ZFX DeepL guard: all DeepL keys are exhausted or invalid' );
	}

	/**
	 * Режим без пулу: використовується ключ із налаштувань TranslatePress.
	 * Пауза 10 хв після 429/456 прив'язана до конкретного ключа, тому
	 * щойно введений новий ключ перевіряється одразу.
	 */
	private static function single_key_mode( $url, $args, $is_translate ) {
		$current = self::key_from_request( $url, $args );
		$tname   = self::T_PAUSE . md5( (string) $current );
		if ( $is_translate && get_transient( $tname ) ) {
			return self::fake( (int) get_transient( $tname ), 'ZFX DeepL guard: paused for this key' );
		}
		$resp = self::raw( $url, $args );
		if ( ! is_wp_error( $resp ) && $is_translate ) {
			$code = (int) wp_remote_retrieve_response_code( $resp );
			if ( 429 === $code || 456 === $code ) {
				set_transient( $tname, $code, 600 );
			}
		}
		return $resp;
	}

	/** Список мов: кеш на 7 днів, запасний вбудований список. */
	private static function languages( $url, $args, $keys ) {
		$type   = ( false !== strpos( $url, 'type=target' ) ) ? 'target' : 'source';
		$cached = get_transient( self::T_LANGS . $type );
		if ( is_array( $cached ) && $cached ) {
			return self::fake( 200, '', $cached );
		}
		$key  = $keys ? self::active_key( $keys ) : null;
		$args = is_array( $args ) ? $args : array();
		$args['timeout'] = 5;
		$resp = $key
			? self::raw( self::swap_host( $url, $key ), self::with_key( $args, $key ) )
			: self::raw( $url, $args );
		if ( ! is_wp_error( $resp ) && 200 === (int) wp_remote_retrieve_response_code( $resp ) ) {
			$list = json_decode( wp_remote_retrieve_body( $resp ), true );
			if ( is_array( $list ) && $list ) {
				set_transient( self::T_LANGS . $type, $list, 7 * DAY_IN_SECONDS );
				return $resp;
			}
		}
		$list = self::builtin_languages( $type );
		set_transient( self::T_LANGS . $type, $list, HOUR_IN_SECONDS );
		return self::fake( 200, '', $list );
	}

	/* ------------------------------------------------------------------ *
	 *  Допоміжне
	 * ------------------------------------------------------------------ */

	private static function raw( $url, $args ) {
		self::$busy = true;
		try {
			$resp = wp_remote_request( $url, $args );
		} finally {
			self::$busy = false;
		}
		return $resp;
	}

	private static function base( $key ) {
		return ( ':fx' === substr( $key, -3 ) ) ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
	}

	/** Ключі Free (":fx") і Pro живуть на різних хостах — підставляємо потрібний. */
	private static function swap_host( $url, $key ) {
		$url = preg_replace( '#^https?://api(-free)?\.deepl\.com#i', self::base( $key ), $url );
		if ( false !== strpos( $url, 'auth_key=' ) ) {
			$url = preg_replace( '/([?&]auth_key=)[^&]*/', '${1}' . rawurlencode( $key ), $url );
		}
		return $url;
	}

	private static function with_key( $args, $key ) {
		$args    = is_array( $args ) ? $args : array();
		$headers = ( isset( $args['headers'] ) && is_array( $args['headers'] ) ) ? $args['headers'] : array();
		foreach ( array_keys( $headers ) as $name ) {
			if ( 'authorization' === strtolower( (string) $name ) ) {
				unset( $headers[ $name ] );
			}
		}
		$headers['Authorization'] = 'DeepL-Auth-Key ' . $key;
		$args['headers']          = $headers;

		if ( isset( $args['body'] ) ) {
			if ( is_array( $args['body'] ) && isset( $args['body']['auth_key'] ) ) {
				$args['body']['auth_key'] = $key;
			} elseif ( is_string( $args['body'] ) && false !== strpos( $args['body'], 'auth_key=' ) ) {
				$args['body'] = preg_replace( '/(^|&)(auth_key=)[^&]*/', '${1}${2}' . rawurlencode( $key ), $args['body'] );
			}
		}
		return $args;
	}

	private static function key_from_request( $url, $args ) {
		if ( is_array( $args ) && isset( $args['headers'] ) && is_array( $args['headers'] ) ) {
			foreach ( $args['headers'] as $name => $value ) {
				if ( 'authorization' === strtolower( (string) $name ) ) {
					return trim( str_ireplace( 'DeepL-Auth-Key', '', (string) $value ) );
				}
			}
		}
		if ( is_array( $args ) && isset( $args['body'] ) && is_array( $args['body'] ) && isset( $args['body']['auth_key'] ) ) {
			return (string) $args['body']['auth_key'];
		}
		if ( preg_match( '/[?&]auth_key=([^&]+)/', $url, $m ) ) {
			return rawurldecode( $m[1] );
		}
		return '';
	}

	/** Відповідь у форматі WP HTTP API (масив, не WP_Error). */
	private static function fake( $code, $message, $json = null ) {
		$body = ( null !== $json ) ? wp_json_encode( $json ) : wp_json_encode( array( 'message' => $message ) );
		return array(
			'headers'       => array( 'content-type' => 'application/json' ),
			'body'          => $body,
			'response'      => array( 'code' => (int) $code, 'message' => $message ? $message : 'OK' ),
			'cookies'       => array(),
			'filename'      => null,
			'http_response' => null,
		);
	}

	private static function builtin_languages( $type ) {
		$src = array(
			'AR' => 'Arabic', 'BG' => 'Bulgarian', 'CS' => 'Czech', 'DA' => 'Danish', 'DE' => 'German',
			'EL' => 'Greek', 'EN' => 'English', 'ES' => 'Spanish', 'ET' => 'Estonian', 'FI' => 'Finnish',
			'FR' => 'French', 'HU' => 'Hungarian', 'ID' => 'Indonesian', 'IT' => 'Italian', 'JA' => 'Japanese',
			'KO' => 'Korean', 'LT' => 'Lithuanian', 'LV' => 'Latvian', 'NB' => 'Norwegian', 'NL' => 'Dutch',
			'PL' => 'Polish', 'PT' => 'Portuguese', 'RO' => 'Romanian', 'RU' => 'Russian', 'SK' => 'Slovak',
			'SL' => 'Slovenian', 'SV' => 'Swedish', 'TR' => 'Turkish', 'UK' => 'Ukrainian', 'ZH' => 'Chinese',
		);
		$out = array();
		if ( 'source' === $type ) {
			foreach ( $src as $code => $name ) {
				$out[] = array( 'language' => $code, 'name' => $name );
			}
			return $out;
		}
		$formal = array( 'DE', 'ES', 'FR', 'IT', 'JA', 'NL', 'PL', 'PT-BR', 'PT-PT', 'RU' );
		unset( $src['EN'], $src['PT'] );
		$src['EN-GB']   = 'English (British)';
		$src['EN-US']   = 'English (American)';
		$src['PT-BR']   = 'Portuguese (Brazilian)';
		$src['PT-PT']   = 'Portuguese (European)';
		$src['ZH-HANS'] = 'Chinese (simplified)';
		$src['ZH-HANT'] = 'Chinese (traditional)';
		ksort( $src );
		foreach ( $src as $code => $name ) {
			$out[] = array( 'language' => $code, 'name' => $name, 'supports_formality' => in_array( $code, $formal, true ) );
		}
		return $out;
	}

	/* ------------------------------------------------------------------ *
	 *  REST для порталу (3.4)
	 * ------------------------------------------------------------------ */

	public static function rest() {
		$perm = function () {
			return current_user_can( 'manage_options' );
		};
		register_rest_route( 'zfx-deepl/v1', '/state', array( 'methods' => 'GET', 'permission_callback' => $perm, 'callback' => array( __CLASS__, 'rest_state' ) ) );
		register_rest_route( 'zfx-deepl/v1', '/keys', array( 'methods' => 'POST', 'permission_callback' => $perm, 'callback' => array( __CLASS__, 'rest_keys' ) ) );
		register_rest_route( 'zfx-deepl/v1', '/probe', array( 'methods' => 'POST', 'permission_callback' => $perm, 'callback' => array( __CLASS__, 'rest_probe' ) ) );
	}

	private static function rest_payload( $extra = array() ) {
		$state = self::state();
		$rows  = array();
		foreach ( self::keys() as $key ) {
			$row    = isset( $state[ self::id( $key ) ] ) && is_array( $state[ self::id( $key ) ] ) ? $state[ self::id( $key ) ] : array();
			$rows[] = array(
				'key'     => $key,
				'status'  => isset( $row['status'] ) ? (string) $row['status'] : 'new',
				'until'   => isset( $row['until'] ) ? (int) $row['until'] : 0,
				'checked' => isset( $row['checked'] ) ? (int) $row['checked'] : 0,
				'last_ok' => isset( $row['last_ok'] ) ? (int) $row['last_ok'] : 0,
				'count'   => isset( $row['count'] ) ? (int) $row['count'] : null,
				'limit'   => isset( $row['limit'] ) ? (int) $row['limit'] : null,
				'note'    => isset( $row['note'] ) ? (string) $row['note'] : '',
			);
		}
		return array_merge( array( 'version' => '3.4', 'site' => home_url(), 'time' => time(), 'keys' => $rows ), $extra );
	}

	/** Список ключів і стан. ?check=1 — спершу перевірити кожен ключ у DeepL (/v2/usage, символи не витрачає). */
	public static function rest_state( $req ) {
		if ( $req->get_param( 'check' ) ) {
			if ( function_exists( 'set_time_limit' ) ) {
				@set_time_limit( 180 );
			}
			foreach ( self::keys() as $key ) {
				self::check_usage( $key );
			}
		}
		return rest_ensure_response( self::rest_payload() );
	}

	/** Замінити список ключів. Порожній список не приймається: так сайт не залишиться без перекладу через помилку. */
	public static function rest_keys( $req ) {
		$in = $req->get_param( 'keys' );
		if ( ! is_array( $in ) || ! $in ) {
			return new WP_Error( 'zfx_bad_keys', 'keys: non-empty array expected', array( 'status' => 400 ) );
		}
		$wanted = self::parse_keys( implode( "\n", array_map( 'strval', $in ) ) );
		if ( count( $wanted ) !== count( array_unique( array_map( 'strval', $in ) ) ) ) {
			return new WP_Error( 'zfx_bad_keys', 'keys: some values do not look like DeepL keys', array( 'status' => 400 ) );
		}
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 180 );
		}
		$existing = self::keys();
		$keep     = array();
		$rejected = array();
		foreach ( $wanted as $key ) {
			if ( in_array( $key, $existing, true ) ) {
				$keep[] = $key;
				continue;
			}
			if ( 'invalid' === self::check_usage( $key ) ) {
				$rejected[] = $key;
				continue;
			}
			$keep[] = $key;
		}
		if ( ! $keep ) {
			return new WP_Error( 'zfx_all_rejected', 'DeepL rejected every new key; list not changed', array( 'status' => 409, 'rejected' => $rejected ) );
		}
		update_option( self::OPT_KEYS, $keep, false );
		$state = self::state();
		$ids   = array_map( array( __CLASS__, 'id' ), $keep );
		foreach ( array_keys( $state ) as $id ) {
			if ( ! in_array( $id, $ids, true ) ) {
				unset( $state[ $id ] );
			}
		}
		self::save_state( $state );
		return rest_ensure_response( self::rest_payload( array( 'rejected' => $rejected ) ) );
	}

	/** Перевірити довільні ключі в DeepL; у базу сайту нічого не пишеться. */
	public static function rest_probe( $req ) {
		$in = $req->get_param( 'keys' );
		if ( ! is_array( $in ) || ! $in || count( $in ) > 50 ) {
			return new WP_Error( 'zfx_bad_keys', 'keys: array of 1..50 expected', array( 'status' => 400 ) );
		}
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 300 );
		}
		$out = array();
		foreach ( self::parse_keys( implode( "\n", array_map( 'strval', $in ) ) ) as $key ) {
			$resp = self::raw(
				self::base( $key ) . '/v2/usage',
				array(
					'method'  => 'GET',
					'timeout' => 8,
					'headers' => array( 'Authorization' => 'DeepL-Auth-Key ' . $key ),
				)
			);
			if ( is_wp_error( $resp ) ) {
				$out[] = array( 'key' => $key, 'status' => 'error', 'code' => 0, 'note' => $resp->get_error_message() );
				continue;
			}
			$code = (int) wp_remote_retrieve_response_code( $resp );
			$body = (string) wp_remote_retrieve_body( $resp );
			$row  = array( 'key' => $key, 'code' => $code, 'note' => 200 === $code ? '' : substr( wp_strip_all_tags( $body ), 0, 200 ) );
			if ( 200 === $code ) {
				$data         = json_decode( $body, true );
				$row['count'] = isset( $data['character_count'] ) ? (int) $data['character_count'] : 0;
				$row['limit'] = isset( $data['character_limit'] ) ? (int) $data['character_limit'] : 0;
				$row['status'] = ( $row['limit'] > 0 && $row['count'] >= $row['limit'] ) ? 'quota' : 'ok';
			} elseif ( 403 === $code ) {
				$row['status'] = 'invalid';
			} elseif ( 456 === $code ) {
				$row['status'] = 'quota';
			} else {
				$row['status'] = 'error';
			}
			$out[] = $row;
		}
		return rest_ensure_response( array( 'version' => '3.4', 'time' => time(), 'keys' => $out ) );
	}

	public static function parse_keys( $text ) {
		$out = array();
		foreach ( preg_split( '/[\s,;]+/', (string) $text ) as $line ) {
			$line = trim( $line );
			if ( preg_match( '/^[A-Za-z0-9\-]{20,80}(:fx)?$/', $line ) && ! in_array( $line, $out, true ) ) {
				$out[] = $line;
			}
		}
		return $out;
	}

	private static function labels() {
		return array(
			'new'     => 'ще не використовувався',
			'ok'      => 'робочий',
			'quota'   => 'ліміт вичерпано',
			'invalid' => 'недійсний або заблокований (403)',
			'error'   => 'помилка перевірки',
		);
	}

	public static function action_links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=' . self::PAGE ) ) . '">Налаштування</a>' );
		return $links;
	}

	/** Старий mu-плагін перехоплює ті самі запити — нагадуємо його прибрати. */
	public static function old_guard_notice() {
		if ( ! current_user_can( 'manage_options' ) || ! defined( 'WPMU_PLUGIN_DIR' ) ) {
			return;
		}
		$old = WPMU_PLUGIN_DIR . '/zfx-deepl-guard.php';
		if ( file_exists( $old ) && realpath( $old ) !== realpath( __FILE__ ) ) {
			echo '<div class="notice notice-warning"><p><strong>ZFX DeepL Keys:</strong> у <code>wp-content/mu-plugins/</code> залишився старий файл <code>zfx-deepl-guard.php</code>. Видаліть або перейменуйте його — два плагіни одночасно заважають один одному.</p></div>';
		}
	}

	private static function mask( $key ) {
		return substr( $key, 0, 4 ) . '…' . substr( $key, -9 );
	}

	/* ------------------------------------------------------------------ *
	 *  Сторінка налаштувань
	 * ------------------------------------------------------------------ */

	public static function menu() {
		add_options_page( 'DeepL ключі', 'DeepL ключі', 'manage_options', self::PAGE, array( __CLASS__, 'page' ) );
	}

	private static function guard_post( $action ) {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Forbidden', 403 );
		}
		check_admin_referer( $action );
	}

	private static function back( $msg ) {
		wp_safe_redirect( add_query_arg( array( 'page' => self::PAGE, 'zfx_msg' => $msg ), admin_url( 'options-general.php' ) ) );
		exit;
	}

	public static function handle_save() {
		self::guard_post( 'zfx_deepl_save' );
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 180 );
		}
		$raw      = isset( $_POST['zfx_keys'] ) ? wp_unslash( $_POST['zfx_keys'] ) : '';
		$wanted   = self::parse_keys( $raw );
		$existing = self::keys();
		$keep     = array();
		$rejected = array();
		$added    = 0;
		$warn     = 0;
		// Кожен новий ключ перед додаванням перевіряється запитом /v2/usage (символи не витрачає).
		foreach ( $wanted as $key ) {
			if ( in_array( $key, $existing, true ) ) {
				$keep[] = $key;
				continue;
			}
			$status = self::check_usage( $key );
			if ( 'invalid' === $status ) {
				$rejected[] = self::mask( $key );
				continue;
			}
			if ( 'ok' !== $status ) {
				$warn++;
			}
			$keep[] = $key;
			$added++;
		}
		update_option( self::OPT_KEYS, $keep, false );
		// Прибираємо стан ключів, яких більше немає у списку.
		$state = self::state();
		$ids   = array_map( array( __CLASS__, 'id' ), $keep );
		foreach ( array_keys( $state ) as $id ) {
			if ( ! in_array( $id, $ids, true ) ) {
				unset( $state[ $id ] );
			}
		}
		self::save_state( $state );

		$text = 'Список збережено: ключів у списку — ' . count( $keep ) . ', нових додано — ' . $added . '.';
		if ( $warn ) {
			$text .= ' З них ' . $warn . ' додано з зауваженням (ліміт вичерпано або перевірка не вдалася) — дивіться таблицю.';
		}
		if ( $rejected ) {
			$text .= ' НЕ додано, бо DeepL відхилив ключ (403): ' . implode( ', ', $rejected ) . '.';
		}
		set_transient( self::T_NOTICE, array( 'type' => $rejected ? 'warning' : 'success', 'text' => $text ), 120 );
		self::back( 'note' );
	}

	public static function handle_mail() {
		self::guard_post( 'zfx_deepl_mail' );
		$raw = isset( $_POST['zfx_emails'] ) ? wp_unslash( $_POST['zfx_emails'] ) : '';
		update_option( self::OPT_MAIL, self::parse_emails( $raw ), false );
		self::back( 'mail' );
	}

	private static function note( $type, $text ) {
		set_transient( self::T_NOTICE, array( 'type' => $type, 'text' => $text ), 120 );
		self::back( 'note' );
	}

	public static function handle_tg() {
		self::guard_post( 'zfx_deepl_tg' );
		$tg    = self::tg();
		$raw   = isset( $_POST['zfx_tg_token'] ) ? trim( (string) wp_unslash( $_POST['zfx_tg_token'] ) ) : '';
		$chats = self::parse_chats( isset( $_POST['zfx_tg_chats'] ) ? wp_unslash( $_POST['zfx_tg_chats'] ) : '' );
		$token = $tg['token'];
		if ( ! empty( $_POST['zfx_tg_clear'] ) ) {
			$token = '';
		} elseif ( '' !== $raw ) {
			$token = self::parse_token( $raw );
			if ( ! $token ) {
				self::note( 'error', 'Токен не схожий на токен бота Telegram (формат 123456789:AA…). Нічого не змінено.' );
			}
		}
		update_option( self::OPT_TG, array( 'token' => $token, 'chats' => $chats ), false );
		if ( $token ) {
			$me = self::tg_call( 'getMe' );
			if ( ! $me['ok'] ) {
				self::note( 'warning', 'Збережено, але Telegram не прийняв токен: ' . $me['error'] . '.' );
			}
			$name = isset( $me['result']['username'] ) ? '@' . $me['result']['username'] : 'бот';
			self::note( 'success', 'Збережено. Бот ' . $name . ' на звʼязку.' . ( $chats ? '' : ' Тепер напишіть боту будь-яке повідомлення і натисніть «Знайти мій chat ID».' ) );
		}
		self::note( 'success', 'Налаштування Telegram збережено.' );
	}

	/** Шукає чати, з яких боту писали, і зберігає їх, якщо поле chat ID порожнє. */
	public static function handle_tgfind() {
		self::guard_post( 'zfx_deepl_tgfind' );
		$tg = self::tg();
		if ( ! $tg['token'] ) {
			self::note( 'warning', 'Спершу збережіть токен бота.' );
		}
		$res = self::tg_call( 'getUpdates', array( 'limit' => 50 ) );
		if ( ! $res['ok'] ) {
			self::note( 'error', 'Telegram відповів помилкою: ' . $res['error'] . '.' );
		}
		$found = array();
		foreach ( (array) $res['result'] as $upd ) {
			foreach ( array( 'message', 'channel_post', 'my_chat_member' ) as $kind ) {
				if ( isset( $upd[ $kind ]['chat']['id'] ) ) {
					$chat = $upd[ $kind ]['chat'];
					$name = isset( $chat['title'] ) ? $chat['title'] : trim( ( isset( $chat['first_name'] ) ? $chat['first_name'] : '' ) . ' ' . ( isset( $chat['last_name'] ) ? $chat['last_name'] : '' ) );
					$found[ (string) $chat['id'] ] = $name;
				}
			}
		}
		if ( ! $found ) {
			self::note( 'warning', 'Чатів не знайдено. Відкрийте бота в Telegram, надішліть йому будь-яке повідомлення (або додайте бота в групу й напишіть там) і натисніть кнопку ще раз.' );
		}
		$list = array();
		foreach ( $found as $id => $name ) {
			$list[] = $id . ( $name ? ' (' . $name . ')' : '' );
		}
		if ( ! $tg['chats'] ) {
			$ids = array_slice( array_keys( $found ), 0, 3 );
			update_option( self::OPT_TG, array( 'token' => $tg['token'], 'chats' => $ids ), false );
			self::note( 'success', 'Знайдено й збережено chat ID: ' . implode( ', ', $list ) . '. Натисніть «Надіслати тестове повідомлення».' );
		}
		self::note( 'success', 'Боту писали з чатів: ' . implode( ', ', $list ) . '. Поле chat ID вже заповнене, тому не змінено.' );
	}

	public static function handle_tgtest() {
		self::guard_post( 'zfx_deepl_tgtest' );
		if ( ! self::tg_ready() ) {
			self::note( 'warning', 'Спершу збережіть токен бота і chat ID.' );
		}
		$site = self::site_name();
		$res  = self::tg_send( "✅ Тест: сповіщення ZFX DeepL Keys із сайту {$site} працюють.\n\nСюди прийде повідомлення, коли всі ключі DeepL вичерпають ліміт або будуть заблоковані.\n\nСтан ключів зараз:\n" . self::status_lines() );
		if ( $res['ok'] ) {
			self::note( $res['error'] ? 'warning' : 'success', 'Тестове повідомлення надіслано в Telegram.' . ( $res['error'] ? ' Але не всюди: ' . $res['error'] . '.' : '' ) );
		}
		self::note( 'error', 'Не надіслано. Відповідь Telegram: ' . $res['error'] . '.' );
	}

	public static function handle_sched() {
		self::guard_post( 'zfx_deepl_sched' );
		$days = isset( $_POST['zfx_days'] ) && is_array( $_POST['zfx_days'] ) ? array_map( 'intval', wp_unslash( $_POST['zfx_days'] ) ) : array();
		$hour = isset( $_POST['zfx_hour'] ) ? (int) $_POST['zfx_hour'] : 9;
		update_option( self::OPT_SCHED, array( 'days' => $days, 'hour' => $hour ), false );
		$s = self::sched();
		update_option( self::OPT_SCHED, $s, false );
		self::note( 'success', $s['days'] ? 'Розклад звіту збережено.' : 'Плановий звіт вимкнено: не вибрано жодного дня.' );
	}

	/** Тестові повідомлення в Telegram: плановий звіт або «впали всі ключі». Стан ключів не змінюється. */
	public static function handle_demo() {
		self::guard_post( 'zfx_deepl_demo' );
		if ( ! self::tg_ready() ) {
			self::note( 'warning', 'Спершу налаштуйте Telegram.' );
		}
		$kind = isset( $_POST['zfx_kind'] ) ? sanitize_key( $_POST['zfx_kind'] ) : 'report';
		$c    = self::counts();
		if ( 'fire' === $kind ) {
			$c['quota'] += $c['ok'];
			$c['ok']     = 0;
			$res         = self::tg_send( self::fire_text( $c, true ) );
		} else {
			$rep = get_option( self::OPT_REPORT, array() );
			$res = self::tg_send( self::report_text( $c, isset( $rep['ok'] ) ? $rep['ok'] : $c['ok'], true ) );
		}
		self::note( $res['ok'] ? 'success' : 'error', $res['ok'] ? 'Тестове повідомлення надіслано в Telegram.' : 'Не надіслано. Відповідь Telegram: ' . $res['error'] . '.' );
	}

	/**
	 * Тест заміни на справжньому DeepL: перед списком тимчасово (лише в памʼяті)
	 * ставиться несправжній ключ, виконується один короткий переклад.
	 * DeepL відхиляє несправжній ключ (403) — плагін має перейти на ключ №1.
	 */
	public static function handle_rotate() {
		self::guard_post( 'zfx_deepl_rotate' );
		$real = self::keys();
		if ( ! $real ) {
			self::note( 'warning', 'Список ключів порожній — тестувати нічого.' );
		}
		delete_transient( self::T_PAUSE . 'rate' );
		self::$override = array_merge( array( self::FAKE_KEY ), $real );
		self::$sim      = true;
		self::$trace    = array();
		$resp = wp_remote_post(
			'https://api-free.deepl.com/v2/translate',
			array(
				'timeout' => 20,
				'headers' => array( 'Authorization' => 'DeepL-Auth-Key ' . self::FAKE_KEY ),
				'body'    => array( 'text' => 'Перевірка заміни ключів', 'source_lang' => 'UK', 'target_lang' => 'RU' ),
			)
		);
		self::$override = null;
		self::$sim      = false;
		$state = self::state();
		unset( $state[ self::id( self::FAKE_KEY ) ] );
		self::save_state( $state );

		$t = self::$trace;
		if ( is_wp_error( $resp ) ) {
			self::note( 'error', 'Тест не вдався через мережеву помилку: ' . $resp->get_error_message() . '.' );
		}
		$steps = array();
		foreach ( isset( $t['dropped'] ) ? $t['dropped'] : array() as $d ) {
			$steps[] = 'ключ ' . $d['label'] . ' → DeepL відповів ' . $d['code'] . ' → пропущено';
		}
		$code = (int) wp_remote_retrieve_response_code( $resp );
		$data = json_decode( wp_remote_retrieve_body( $resp ), true );
		$out  = isset( $data['translations'][0]['text'] ) ? $data['translations'][0]['text'] : '';
		if ( 200 === $code && $out && ! empty( $t['to'] ) && ! empty( $t['dropped'] ) ) {
			$steps[] = 'ключ ' . $t['to'] . ' → DeepL відповів 200, переклад: «' . $out . '»';
			if ( self::tg_ready() ) {
				self::tg_send( self::switch_text( $t['dropped'], $t['to'], self::counts(), true ) );
			}
			self::note( 'success', 'Заміна працює. Кроки: ' . implode( '; ', $steps ) . '. Збережений список ключів не змінювався.' );
		}
		self::note( 'error', 'Заміна НЕ спрацювала як очікувалось. Кроки: ' . ( $steps ? implode( '; ', $steps ) : 'немає' ) . '. Підсумкова відповідь DeepL: ' . $code . '.' );
	}

	/** Архів плагіна з вшитими ботом, чатами й розкладом (без ключів DeepL) — для інших сайтів. */
	public static function handle_export() {
		self::guard_post( 'zfx_deepl_export' );
		if ( ! class_exists( 'ZipArchive' ) ) {
			self::note( 'error', 'На сервері немає розширення PHP zip — архів зібрати не вдалося.' );
		}
		$tg = self::tg();
		if ( ! $tg['token'] || ! $tg['chats'] ) {
			self::note( 'warning', 'Спершу налаштуйте Telegram на цьому сайті.' );
		}
		$cfg  = "<?php\nif ( ! defined( 'ABSPATH' ) ) {\n\texit;\n}\nreturn " . var_export( array( 'token' => $tg['token'], 'chats' => $tg['chats'], 'sched' => self::sched() ), true ) . ";\n";
		$tmp  = wp_tempnam( 'zfx-deepl-keys' );
		$zip  = new ZipArchive();
		if ( true !== $zip->open( $tmp, ZipArchive::OVERWRITE ) ) {
			self::note( 'error', 'Не вдалося створити архів у тимчасовій теці.' );
		}
		$zip->addFromString( 'zfx-deepl-keys/zfx-deepl-keys.php', file_get_contents( __FILE__ ) );
		$zip->addFromString( 'zfx-deepl-keys/config.php', $cfg );
		$zip->close();
		nocache_headers();
		header( 'Content-Type: application/zip' );
		header( 'Content-Disposition: attachment; filename="zfx-deepl-keys.zip"' );
		header( 'Content-Length: ' . filesize( $tmp ) );
		readfile( $tmp );
		@unlink( $tmp );
		exit;
	}

	public static function handle_testmail() {
		self::guard_post( 'zfx_deepl_testmail' );
		$to = self::emails();
		if ( ! $to ) {
			set_transient( self::T_NOTICE, array( 'type' => 'warning', 'text' => 'Спершу збережіть хоча б одну адресу.' ), 120 );
			self::back( 'note' );
		}
		$error = '';
		$catch = function ( $wp_error ) use ( &$error ) {
			$error = is_object( $wp_error ) && method_exists( $wp_error, 'get_error_message' ) ? $wp_error->get_error_message() : 'unknown';
		};
		add_action( 'wp_mail_failed', $catch );
		$site = self::site_name();
		$sent = wp_mail(
			$to,
			'[' . $site . '] DeepL: тестовий лист',
			"Це тестовий лист плагіна ZFX DeepL Keys із сайту {$site}.\n\nНа цю адресу прийде повідомлення, коли всі ключі DeepL вичерпають ліміт або будуть заблоковані.\n\nСтан ключів зараз:\n" . self::status_lines()
		);
		remove_action( 'wp_mail_failed', $catch );
		$text = $sent
			? 'Тестовий лист передано на відправку: ' . implode( ', ', $to ) . '. Перевірте пошту (і папку «Спам»).'
			: 'Лист НЕ відправлено. Помилка сервера: ' . ( $error ? $error : 'wp_mail повернув false' ) . '.';
		set_transient( self::T_NOTICE, array( 'type' => $sent ? 'success' : 'error', 'text' => $text ), 120 );
		self::back( 'note' );
	}

	public static function handle_check() {
		self::guard_post( 'zfx_deepl_check' );
		foreach ( self::keys() as $key ) {
			self::check_usage( $key );
		}
		self::back( 'checked' );
	}

	public static function handle_reset() {
		self::guard_post( 'zfx_deepl_reset' );
		delete_option( self::OPT_STATE );
		delete_option( self::OPT_ALERT );
		delete_transient( self::T_PAUSE . 'rate' );
		delete_transient( self::T_LANGS . 'source' );
		delete_transient( self::T_LANGS . 'target' );
		self::back( 'reset' );
	}

	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$keys   = self::keys();
		$state  = self::state();
		$labels = self::labels();
		$msgs = array(
			'mail'    => 'Адреси для сповіщень збережено.',
			'checked' => 'Ключі перевірено.',
			'reset'   => 'Статуси та паузи скинуто.',
		);
		$msg    = isset( $_GET['zfx_msg'] ) ? sanitize_key( $_GET['zfx_msg'] ) : '';
		$action = esc_url( admin_url( 'admin-post.php' ) );

		echo '<div class="wrap"><h1>DeepL ключі</h1>';
		if ( isset( $msgs[ $msg ] ) ) {
			echo '<div class="notice notice-success"><p>' . esc_html( $msgs[ $msg ] ) . '</p></div>';
		}
		$note = get_transient( self::T_NOTICE );
		if ( 'note' === $msg && is_array( $note ) ) {
			delete_transient( self::T_NOTICE );
			echo '<div class="notice notice-' . esc_attr( $note['type'] ) . '"><p>' . esc_html( $note['text'] ) . '</p></div>';
		}
		echo '<p>Ключі використовуються по черзі зверху вниз. Коли ключ вичерпує ліміт або стає недійсним, плагін одразу переходить до наступного. Вичерпаний ключ перевіряється знову через 6 годин. Ключ у налаштуваннях TranslatePress можна не змінювати: поки тут є хоча б один ключ, використовується цей список.</p>';

		if ( $keys ) {
			echo '<table class="widefat striped" style="max-width:900px"><thead><tr><th>#</th><th>Ключ</th><th>Стан</th><th>Використано</th><th>Перевірено</th><th>Повторна перевірка</th></tr></thead><tbody>';
			$active_shown = false;
			foreach ( $keys as $i => $key ) {
				$row    = isset( $state[ self::id( $key ) ] ) ? $state[ self::id( $key ) ] : array();
				$status = isset( $row['status'] ) ? $row['status'] : 'new';
				$label  = isset( $labels[ $status ] ) ? $labels[ $status ] : $status;
				if ( ! $active_shown && ( 'ok' === $status || 'new' === $status ) ) {
					$label       .= ' — використовується зараз';
					$active_shown = true;
				}
				if ( ! empty( $row['note'] ) ) {
					$label .= ' (' . $row['note'] . ')';
				}
				$usage = isset( $row['limit'] ) && $row['limit']
					? number_format_i18n( (int) $row['count'] ) . ' / ' . number_format_i18n( (int) $row['limit'] )
					: '—';
				$checked = ! empty( $row['checked'] ) ? wp_date( 'd.m H:i', (int) $row['checked'] ) : '—';
				$until   = ! empty( $row['until'] ) && $row['until'] > time() ? wp_date( 'd.m H:i', (int) $row['until'] ) : '—';
				echo '<tr><td>' . (int) ( $i + 1 ) . '</td><td><code>' . esc_html( self::mask( $key ) ) . '</code></td><td>' . esc_html( $label ) . '</td><td>' . esc_html( $usage ) . '</td><td>' . esc_html( $checked ) . '</td><td>' . esc_html( $until ) . '</td></tr>';
			}
			echo '</tbody></table>';

			echo '<div style="margin-top:12px">';
			echo '<form method="post" action="' . $action . '" style="display:inline-block;margin-right:8px"><input type="hidden" name="action" value="zfx_deepl_check">';
			wp_nonce_field( 'zfx_deepl_check' );
			echo '<button class="button">Перевірити всі ключі зараз</button></form>';
			echo '<form method="post" action="' . $action . '" style="display:inline-block"><input type="hidden" name="action" value="zfx_deepl_reset">';
			wp_nonce_field( 'zfx_deepl_reset' );
			echo '<button class="button">Скинути статуси й паузи</button></form>';
			echo '</div>';
		}

		echo '<h2>Список ключів</h2>';
		echo '<form method="post" action="' . $action . '"><input type="hidden" name="action" value="zfx_deepl_save">';
		wp_nonce_field( 'zfx_deepl_save' );
		echo '<textarea name="zfx_keys" rows="18" cols="60" class="code" spellcheck="false" placeholder="Один ключ на рядок">' . esc_textarea( implode( "\n", $keys ) ) . '</textarea>';
		echo '<p class="description">Один ключ на рядок. Ключі Free закінчуються на <code>:fx</code>. Кожен новий ключ перед додаванням перевіряється в DeepL: відхилені (403) у список не потрапляють. Порожній список вимикає ротацію — тоді працює ключ із TranslatePress.</p>';
		echo '<p><button class="button button-primary">Перевірити й зберегти список</button></p></form>';

		$tg = self::tg();
		echo '<h2>Сповіщення в Telegram</h2>';
		echo '<p>Повідомлення надходить, коли робочих ключів не залишилось: усі вичерпали ліміт або заблоковані. Повторюється не частіше ніж раз на 12 годин, поки ключі не запрацюють.</p>';
		echo '<ol style="max-width:820px"><li>У Telegram відкрийте <code>@BotFather</code>, надішліть <code>/newbot</code>, задайте імʼя — отримаєте токен.</li><li>Вставте токен нижче і натисніть «Зберегти».</li><li>Відкрийте свого бота, натисніть Start (або додайте його в групу й напишіть там будь-що).</li><li>Натисніть «Знайти мій chat ID», потім «Надіслати тестове повідомлення».</li></ol>';
		echo '<form method="post" action="' . $action . '"><input type="hidden" name="action" value="zfx_deepl_tg">';
		wp_nonce_field( 'zfx_deepl_tg' );
		echo '<table class="form-table" role="presentation" style="max-width:820px"><tr><th scope="row"><label for="zfx_tg_token">Токен бота</label></th><td>';
		echo '<input type="password" id="zfx_tg_token" name="zfx_tg_token" class="regular-text" value="" autocomplete="new-password" placeholder="' . esc_attr( $tg['token'] ? 'збережено (…' . substr( $tg['token'], -4 ) . ') — залиште порожнім, щоб не міняти' : '123456789:AA…' ) . '">';
		if ( $tg['token'] ) {
			echo ' <label><input type="checkbox" name="zfx_tg_clear" value="1"> видалити токен</label>';
		}
		echo '</td></tr><tr><th scope="row"><label for="zfx_tg_chats">Chat ID</label></th><td>';
		echo '<input type="text" id="zfx_tg_chats" name="zfx_tg_chats" class="regular-text" value="' . esc_attr( implode( ', ', $tg['chats'] ) ) . '" placeholder="заповниться кнопкою «Знайти мій chat ID»">';
		echo '<p class="description">До трьох чатів через кому: особистий, група (число з мінусом) або канал (<code>@назва</code>, бот має бути адміністратором).</p>';
		echo '</td></tr></table><p><button class="button button-primary">Зберегти</button></p></form>';
		echo '<form method="post" action="' . $action . '" style="display:inline-block;margin-right:8px"><input type="hidden" name="action" value="zfx_deepl_tgfind">';
		wp_nonce_field( 'zfx_deepl_tgfind' );
		echo '<button class="button">Знайти мій chat ID</button></form>';
		echo '<form method="post" action="' . $action . '" style="display:inline-block"><input type="hidden" name="action" value="zfx_deepl_tgtest">';
		wp_nonce_field( 'zfx_deepl_tgtest' );
		echo '<button class="button">Надіслати тестове повідомлення</button></form>';

		$s     = self::sched();
		$names = array( 1 => 'Пн', 2 => 'Вт', 3 => 'Ср', 4 => 'Чт', 5 => 'Пт', 6 => 'Сб', 7 => 'Нд' );
		echo '<h2>Плановий звіт у Telegram</h2>';
		echo '<p>Короткий звіт: скільки ключів робочих із скількох, скільки було минулого разу і чи потрібна заміна. Перед звітом усі ключі перевіряються. Час — за годинником сайту (' . esc_html( wp_timezone_string() ) . ').</p>';
		echo '<form method="post" action="' . $action . '"><input type="hidden" name="action" value="zfx_deepl_sched">';
		wp_nonce_field( 'zfx_deepl_sched' );
		foreach ( $names as $n => $label ) {
			echo '<label style="margin-right:10px"><input type="checkbox" name="zfx_days[]" value="' . (int) $n . '"' . ( in_array( $n, $s['days'], true ) ? ' checked' : '' ) . '> ' . esc_html( $label ) . '</label>';
		}
		echo ' о <select name="zfx_hour">';
		for ( $h = 0; $h < 24; $h++ ) {
			echo '<option value="' . $h . '"' . ( $h === $s['hour'] ? ' selected' : '' ) . '>' . sprintf( '%02d:00', $h ) . '</option>';
		}
		echo '</select> <button class="button button-primary">Зберегти розклад</button></form>';

		echo '<h2>Тести</h2>';
		echo '<p>Усі тестові повідомлення підписані «ТЕСТ». Збережений список ключів і їхній стан не змінюються.</p>';
		$tests = array(
			array( 'zfx_deepl_rotate', '', 'Тест заміни ключа (справжній запит до DeepL)' ),
			array( 'zfx_deepl_demo', 'report', 'Показати плановий звіт' ),
			array( 'zfx_deepl_demo', 'fire', 'Показати «впали всі ключі»' ),
		);
		foreach ( $tests as $t ) {
			echo '<form method="post" action="' . $action . '" style="display:inline-block;margin:0 8px 8px 0"><input type="hidden" name="action" value="' . esc_attr( $t[0] ) . '">';
			if ( $t[1] ) {
				echo '<input type="hidden" name="zfx_kind" value="' . esc_attr( $t[1] ) . '">';
			}
			wp_nonce_field( $t[0] );
			echo '<button class="button">' . esc_html( $t[2] ) . '</button></form>';
		}
		echo '<p class="description">Тест заміни ставить перед списком несправжній ключ (лише на час тесту), DeepL його відхиляє, і плагін має перейти на ключ №1. Витрачає близько 25 символів.</p>';

		echo '<h2>Встановлення на інші сайти</h2>';
		echo '<p>Архів плагіна з уже вшитими ботом, чатами й розкладом. На новому сайті достатньо встановити його й додати ключі DeepL — Telegram запрацює одразу. Ключі DeepL в архів не потрапляють. Архів містить токен бота — не передавайте його стороннім.</p>';
		echo '<form method="post" action="' . $action . '"><input type="hidden" name="action" value="zfx_deepl_export">';
		wp_nonce_field( 'zfx_deepl_export' );
		echo '<button class="button button-primary">Завантажити плагін для інших сайтів</button></form>';

		echo '<h2>Сповіщення на пошту</h2>';
		echo '<p>Лист надходить, коли робочих ключів не залишилось: усі вичерпали ліміт або заблоковані. Поки ключі не запрацюють, лист повторюється не частіше ніж раз на 12 годин.</p>';
		echo '<form method="post" action="' . $action . '" style="display:inline-block;margin-right:8px"><input type="hidden" name="action" value="zfx_deepl_mail">';
		wp_nonce_field( 'zfx_deepl_mail' );
		echo '<input type="text" name="zfx_emails" class="regular-text" value="' . esc_attr( implode( ', ', self::emails() ) ) . '" placeholder="name@example.com, second@example.com"> ';
		echo '<button class="button button-primary">Зберегти адреси</button>';
		echo '<p class="description">Одна або дві адреси через кому.</p></form>';
		echo '<form method="post" action="' . $action . '"><input type="hidden" name="action" value="zfx_deepl_testmail">';
		wp_nonce_field( 'zfx_deepl_testmail' );
		echo '<button class="button">Надіслати тестовий лист</button></form>';
		echo '</div>';
	}
}

ZFX_DeepL_Keys::init();

register_deactivation_hook( __FILE__, array( 'ZFX_DeepL_Keys', 'deactivate' ) );

endif;
