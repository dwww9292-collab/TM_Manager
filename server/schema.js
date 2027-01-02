// 테이블 정의. 컬럼을 추가하면 서버가 시작될 때 자동으로 DB에 반영됩니다.
// t = 문자, n = 숫자, j = JSON
const t = s => Object.fromEntries(s.trim().split(/\s+/).map(c => [c, 't']));
const n = s => Object.fromEntries(s.trim().split(/\s+/).map(c => [c, 'n']));
const j = s => Object.fromEntries(s.trim().split(/\s+/).map(c => [c, 'j']));
const audit = t('created_at created_by updated_at updated_by');

export const TABLES = {
  users: { cols: { ...t('login_id name dept code phone ext mobile fax email role pw_hash memo'), ...n('active') } },
  sessions: { cols: { ...t('token_hash created_at'), ...n('user_id') } },
  throttle: { cols: { ...t('name at'), ...n('n') } }, // 로그인 실패 횟수
  events: { cols: { ...t('at type data') } }, // 실시간 알림 (한 시간 뒤 지움)
  settings: { key: 'key', cols: t('key value') },
  codes: { cols: { ...t('grp code name parent'), ...n('sort') } },

  customers: {
    cols: {
      ...t(`code reg_date status class_a class_b class_c first_sales dept manager
            contract_date delivery_due first_delivery stop_date
            name short_name tel ext fax contact sub_contact mobile zip addr addr2 dzip daddr daddr2
            corp_no biz_no ceo branch listed biz_type biz_item homepage email
            tax_name tax_title tax_mobile tax_dept tax_email remark parent_code erp_code tosp
            deleted_at deleted_by`),
      ...n('sales_amt office_cnt prod_cnt balance'), ...j('mgmt erp'), ...audit,
    },
  },
  contacts: {
    child: true,
    cols: {
      ...t(`work name title dept duty mobile tel ext fax email homepage remark sort
            birth career wedding hobby tendency company erp_code zip addr addr2 join_date leave_date class_a class_b`),
      ...n('customer_id'), ...j('memos history'), ...audit,
    },
  },
  product_bases: { child: true, cols: { ...t('code cls license_no first_date free_end paid_end'), ...n('customer_id tosp'), ...j('keylocks'), ...audit } },
  product_orders: { child: true, cols: { ...t('contract_date license_no order_type'), ...n('customer_id'), ...j('items keylocks'), ...audit } },
  maintenances: {
    child: true,
    cols: {
      ...t('product state contract_date end_date type pay_method pay_cycle manager report_state report_month note'),
      ...n('customer_id back_fee amount'), ...j('items keylocks'), ...audit,
    },
  },
  visits: { child: true, cols: { ...t('visit_date visit_time state doc_type purpose visitor visitor_code body'), ...n('customer_id'), ...audit } },
  quotes: {
    child: true,
    cols: {
      ...t(`no quote_date state tax_type title contact mobile tel fax email dept writer sales sales_mobile sales_tel sales_fax sales_email
            warehouse site site_code pjt_name pay_term valid_term due_date cls progress_cls ref pjt partner_type remark`),
      ...n('customer_id supply vat total order_amt vat_included site_nocode'), ...j('items'), ...audit,
    },
  },
  histories: { child: true, cols: { ...t('reg_date writer dept scope title memo'), ...n('customer_id'), ...audit } },
  receipts: {
    cols: {
      ...t(`received_at customer_name tel call_status contact module detail content receiver handler answer result
            kind state line tosp handled_at deleted_at deleted_by call_id`),
      ...n('customer_id'), ...audit,
    },
  },
  receipt_views: { cols: { ...t('user viewed_at'), ...n('receipt_id') } },
  faqs: { cols: { ...t('question answer'), ...audit } },
  files: { cols: { ...t('owner_type name mime path created_at created_by'), ...n('owner_id size') } },
  memos: { cols: { ...t('body updated_at'), ...n('user_id') } },
  audit_log: { cols: { ...t('at user action tbl before'), ...n('row_id') } },
};

export const INDEXES = [
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_users_login ON users(login_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_customers_code ON customers(code)',
  'CREATE INDEX IF NOT EXISTS ix_customers_name ON customers(name)',
  'CREATE INDEX IF NOT EXISTS ix_customers_reg ON customers(reg_date)',
  'CREATE INDEX IF NOT EXISTS ix_receipts_state ON receipts(state, received_at)',
  'CREATE INDEX IF NOT EXISTS ix_receipts_cust ON receipts(customer_id, received_at)',
  'CREATE INDEX IF NOT EXISTS ix_receipts_call ON receipts(call_id)',
  'CREATE INDEX IF NOT EXISTS ix_views ON receipt_views(receipt_id)',
  'CREATE INDEX IF NOT EXISTS ix_files ON files(owner_type, owner_id)',
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_codes ON codes(grp, parent, name)',
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_sessions ON sessions(token_hash)',
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_throttle ON throttle(name)',
  ...['contacts', 'product_bases', 'product_orders', 'maintenances', 'visits', 'quotes', 'histories']
    .map(x => `CREATE INDEX IF NOT EXISTS ix_${x}_cust ON ${x}(customer_id)`),
];

// 원본 프로그램의 콤보 목록. 시스템관리 > 환경설정 > 코드관리에서 바꿀 수 있습니다.
const list = s => s.split('|').map(x => x.trim()).filter(Boolean);
const coded = s => list(s).map(x => { const i = x.indexOf(' '); return [x.slice(0, i), x.slice(i + 1)]; });
export const CODES = {
  고객상태: list('정상(수신동의)|무상기간|영업기회중|계약가능성|계약진행(입금전)|대리점전출|센터전출|반품/취소|폐업|파기|IU|정상(수신미동의)|구매문의|보상기간|협력업체'),
  분류A: coded('1 PMS|10 SmartA|100 SmartA TAX|1000 Wehago (기업용)|1001 Wehago (세무용)|1002 Amaranth 10(구축)|1003 Amaranth 10(클라우드)|120 SmartA클라우드|130 iu|140 BIZBOX클라우드|150 BIZBOX|2 SI|20 SmartA Cloud Edition|30 ICUBE|40 ICUBE클라우드|50 G20|60 G20클라우드|61 SmartA Premium Package|70 건설ERP|71 클라우드FAX|80 보안서비스|90 자사거래처'),
  분류B: coded('1 PMS|2 SI|20 APO|23 ICUBE|24 ICUBE+APO|25 ICUBE+APO+IDC|26 G20|27 G20+APO|28 G20+APO+IDC|29 BIZBOX클라우드|30 BIZBOX클라우드+APO|31 BIZBOX|33 BIZBOX+APO|35 IDC(한누비)|36 IDC(비즈온)|40 IU|50 SmartA|51 SmartA+APO|52 SmartA+APO+IDC|53 SmartA Cloud Edtion|54 SmartA Premium Package|56 Wehago(기업용)|57 Wehago(세무용)|58 Amarnath10(구축)|59 Amarnath10(클라우드)'),
  분류C: coded('1 1유저|10 10유저|100 5유저미만|11 11유저|12 12유저|13 13유저|14 14유저|15 15유저|16 16유저|17 17유저|18 18유저|19 19유저|2 2유저|20 10유저미만|21 20유저|22 21유저|23 22유저|24 23유저|25 24유저|26 25유저|3 3유저|30 15유저미만|4 4유저|40 20유저미만|5 5유저|50 25유저미만|6 6유저|60 30유저미만|61 35유저미만'),
  서비스분류: list('SmartA|SmartA Cloud Edition|ICube|ICube Cloud Edition|G20|ICube(건설)|APO|C3|IU|Alpha|Alpha 클라우드|smartfax|SmartA Premium Package|정산수정|Wehago (기업용)|Wehago T|Wehago 코로나패키지|Wehago Single Pack|Wehago - 올인원팩1|Wehago - 올인원팩2|Wehago - 올인원팩3|Amaranth 10 C/S|Amaranth 10 Cloud'),
  유지보수분류: list('SmartA|SmartA Cloud Edition|ICUBE|ICube Cloud Edition|G20|ICUBE(건설)|APO|C3|IU|Alpha Cloud|Alpha|IDC서비스(더존)|IDC서비스(한누비)|클라우드팩스|정산수정|Wehago (기업용)|Wehago T|Wehago 코로나패키지|Wehago Single Pack|Wehago - 올인원팩1|Wehago - 올인원팩2|Wehago - 올인원팩3|Amaranth 10 C/S|Amaranth 10 Cloud|PMS|SI'),
  접수모듈: list('큐브|G20|SMA|기타|WHG|그룹웨어|A10'),
  접수상세: list('시스템|회계|인사|법인개인|예산|물류|무역|생산|기타|가입'),
  접수결과: list('처리예정|처리중|재메모|재메모미결|본사접수|처리완료|난이도-상***|난이도-중**|난이도-하*'),
  직책: list('대표이사|부사장|실장|부장|차장|과장|대리|사원|인턴사원|전무|상무|이사|고문|팀장|매니저'),
  소속부서: list('재무팀|재경팀|총무팀|구매팀|영업팀|전산팀|홍보팀'),
  담당업무: list('회계관리|인사관리|구매관리|영업관리|외주관리|생산관리|원가관리|총괄관리업무'),
  명함분류A: [], 명함분류B: [],
  관리항목: list('구축영업여부|세미나참석여부|자체신고여부|자체ERP이력|FAX사용|공장보유|공단여부|고객사등급|업셀문의여부'),
  관리항목값: list('여|부'),
  견적고객분류: coded('10 SMART|11 G20|12 ICUBE|13 IU|14 비즈박스알파|15 위하고|16 비즈워크'),
  견적진행분류: coded('10 일반|11 스마트공장지원사업|12 서비스지원사업|13 일가양득지원사업|14 클라우드지원사업|15 설립중|16 결재중|17 보류|18 출범|19 예비상장(코스닥)'),
  발주구분: list('신규|추가|교체|해지'),
  계약유형: list('신규|재계약'),
  계약상태: list('계약|동의서|보류'),
  납부방법: list('지로|무통장|자동이체|카드'),
  납입형태: list('년납|반기납|분기납|월납'),
  신고상태: list('계약|해지'),
  방문문서분류: [], 재고창고: list('본사창고'), 견적제목: [],
};
