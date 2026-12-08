// Translations on the student page (index.html). Needs sortkit.js (SK.LANGS, SK.plain) and common.js ($).
// Two kinds of translation work together:
//   1. The page's own words (buttons, messages, join steps) come from the table below, in the languages marked ui:true in SK.LANGS.
//      Any text on the page that is exactly one of the English strings is swapped for the student's language, by a scan of the page and
//      a MutationObserver, so the page's other code keeps writing plain English. A string with {n} or {lane} in it is a template.
//   2. The question itself (its text, the lanes, the cards, the piece labels) comes from the teacher's translations on the question
//      (q.tr, see README). LANG.view(q) returns a copy with those words swapped in. Ids and answers never change, so grading cannot.
// A student picks a language once; it is kept in this browser (localStorage) and applies to every question. English is always one tap away.
const LANG = (() => {
  const CODES = ['es', 'ar', 'ht', 'fr', 'so', 'vi', 'zh', 'pt']; // column order of the table
  const ROWS = [
    ["Join class", "Unirse a la clase", "الانضمام إلى الصف", "Antre nan klas la", "Rejoindre la classe", "Ku biir fasalka", "Vào lớp", "加入班级", "Entrar na turma"],
    ["Type your class code", "Escribe el código de tu clase", "اكتب رمز صفك", "Tape kòd klas ou a", "Écris le code de ta classe", "Qor koodhka fasalkaaga", "Nhập mã lớp của em", "输入你的班级代码", "Digite o código da sua turma"],
    ["Class code", "Código de la clase", "رمز الصف", "Kòd klas la", "Code de la classe", "Koodhka fasalka", "Mã lớp", "班级代码", "Código da turma"],
    ["Class", "Clase", "الصف", "Klas", "Classe", "Fasalka", "Lớp", "班级", "Turma"],
    ["Nickname", "Apodo", "الاسم المستعار", "Tinon", "Surnom", "Naanaysta", "Biệt danh", "昵称", "Apelido"],
    ["Your nickname", "Tu apodo", "اسمك المستعار", "Tinon ou", "Ton surnom", "Naanaysta", "Biệt danh của em", "你的昵称", "Seu apelido"],
    ["Nickname (you can skip this)", "Apodo (puedes omitirlo)", "الاسم المستعار (يمكنك تخطي هذا)", "Tinon (ou ka pase li)", "Surnom (tu peux passer)", "Naanays (waad ka boodi kartaa)", "Biệt danh (em có thể bỏ qua)", "昵称（可以不填）", "Apelido (você pode pular)"],
    ["Next", "Siguiente", "التالي", "Pwochen", "Suivant", "Xiga", "Tiếp", "下一步", "Próximo"],
    ["Join", "Unirse", "انضمام", "Antre", "Rejoindre", "Ku biir", "Vào", "加入", "Entrar"],
    ["Change", "Cambiar", "تغيير", "Chanje", "Changer", "Beddel", "Đổi", "更改", "Alterar"],
    ["Tap your team. You can type a nickname too. Do not use your last name.", "Toca tu equipo. También puedes escribir un apodo. No uses tu apellido.", "اضغط على فريقك. يمكنك أيضًا كتابة اسم مستعار. لا تستخدم اسم عائلتك.", "Peze sou ekip ou a. Ou ka tape yon tinon tou. Pa itilize siyati ou.", "Touche ton équipe. Tu peux aussi écrire un surnom. N’utilise pas ton nom de famille.", "Taabo kooxdaada. Waxaad kaloo qori kartaa naanays. Ha isticmaalin magaca qoyskaaga.", "Chạm vào đội của em. Em cũng có thể nhập biệt danh. Đừng dùng họ của em.", "点一下你的小组。你也可以输入昵称。不要使用你的姓。", "Toque na sua equipe. Você também pode digitar um apelido. Não use seu sobrenome."],
    ["Type a nickname. Do not use your last name.", "Escribe un apodo. No uses tu apellido.", "اكتب اسمًا مستعارًا. لا تستخدم اسم عائلتك.", "Tape yon tinon. Pa itilize siyati ou.", "Écris un surnom. N’utilise pas ton nom de famille.", "Qor naanays. Ha isticmaalin magaca qoyskaaga.", "Nhập biệt danh. Đừng dùng họ của em.", "输入一个昵称。不要使用你的姓。", "Digite um apelido. Não use seu sobrenome."],
    ["Tap your team", "Toca tu equipo", "اضغط على فريقك", "Peze sou ekip ou a", "Touche ton équipe", "Taabo kooxdaada", "Chạm vào đội của em", "点一下你的小组", "Toque na sua equipe"],
    ["Tap your initials", "Toca tus iniciales", "اضغط على أحرفك الأولى", "Peze sou premye lèt non ou", "Touche tes initiales", "Taabo xarfaha hore ee magacaaga", "Chạm vào chữ cái đầu tên của em", "点一下你名字的首字母", "Toque nas suas iniciais"],
    ["Type the class code", "Escribe el código de la clase", "اكتب رمز الصف", "Tape kòd klas la", "Écris le code de la classe", "Qor koodhka fasalka", "Nhập mã lớp", "输入班级代码", "Digite o código da turma"],
    ["Tap your team first", "Primero toca tu equipo", "اضغط على فريقك أولًا", "Peze sou ekip ou a anvan", "Touche d’abord ton équipe", "Marka hore taabo kooxdaada", "Hãy chạm vào đội của em trước", "请先点一下你的小组", "Primeiro toque na sua equipe"],
    ["Type a nickname", "Escribe un apodo", "اكتب اسمًا مستعارًا", "Tape yon tinon", "Écris un surnom", "Qor naanays", "Nhập biệt danh", "输入昵称", "Digite um apelido"],
    ["Connecting… Please wait. This can take one minute. Stay on this page.", "Conectando… Espera, por favor. Puede tardar un minuto. Quédate en esta página.", "جارٍ الاتصال… يرجى الانتظار. قد يستغرق هذا دقيقة. ابقَ في هذه الصفحة.", "N ap konekte… Tanpri tann. Sa ka pran yon minit. Rete sou paj sa a.", "Connexion… Attends, s’il te plaît. Cela peut prendre une minute. Reste sur cette page.", "Waa la xiraya… Fadlan sug. Waxay qaadan kartaa hal daqiiqo. Ku sugnow boggan.", "Đang kết nối… Em vui lòng đợi. Việc này có thể mất một phút. Hãy ở lại trang này.", "正在连接…请稍等，可能需要一分钟。请留在这个页面。", "Conectando… Aguarde, por favor. Pode levar um minuto. Fique nesta página."],
    ["Waiting for your teacher’s question…", "Esperando la pregunta de tu docente…", "في انتظار سؤال معلمك…", "N ap tann kesyon pwofesè ou a…", "En attente de la question de ton enseignant…", "Waxaa la sugayaa su’aasha macallinkaaga…", "Đang chờ câu hỏi của thầy/cô…", "正在等老师的问题…", "Aguardando a pergunta do seu professor…"],
    ["How is your work?", "¿Cómo va tu trabajo?", "كيف يسير عملك؟", "Kijan travay ou ap mache?", "Comment va ton travail ?", "Shaqadaadu sidee u socotaa?", "Bài làm của em thế nào?", "你做得怎么样？", "Como está o seu trabalho?"],
    ["I need help", "Necesito ayuda", "أحتاج إلى مساعدة", "Mwen bezwen èd", "J’ai besoin d’aide", "Waxaan u baahanahay caawimaad", "Em cần giúp đỡ", "我需要帮助", "Preciso de ajuda"],
    ["No team yet", "Aún sin equipo", "لا يوجد فريق بعد", "Poko gen ekip", "Pas encore d’équipe", "Weli kooxna ma haysatid", "Chưa có đội", "还没有小组", "Ainda sem equipe"],
    ["Almost", "Casi", "تقريبًا", "Preske", "Presque", "Ku dhawaad", "Gần xong", "快好了", "Quase"],
    ["I understand", "Entiendo", "أنا أفهم", "Mwen konprann", "Je comprends", "Waan fahmay", "Em hiểu rồi", "我明白了", "Eu entendo"],
    ["Frozen", "En pausa", "متوقف مؤقتًا", "An poz", "En pause", "Hakad", "Tạm dừng", "暂停", "Em pausa"],
    ["Look at your teacher. Your work is saved. You can start again soon.", "Mira a tu docente. Tu trabajo está guardado. Pronto podrás seguir.", "انظر إلى معلمك. عملك محفوظ. ستبدأ من جديد قريبًا.", "Gade pwofesè ou a. Travay ou sove. Ou pral kapab kòmanse ankò talè konsa.", "Regarde ton enseignant. Ton travail est enregistré. Tu pourras reprendre bientôt.", "Fiiri macallinkaaga. Shaqadaada waa la kaydiyay. Dhawaan ayaad dib u bilaabi kartaa.", "Hãy nhìn thầy/cô. Bài của em đã được lưu. Em sẽ sớm làm tiếp được.", "请看老师。你的作品已保存。很快就可以继续。", "Olhe para o seu professor. Seu trabalho está salvo. Você poderá continuar logo."],
    ["Reconnecting… keep drawing, your work is saved.", "Reconectando… sigue dibujando, tu trabajo está guardado.", "جارٍ إعادة الاتصال… تابع الرسم، عملك محفوظ.", "N ap rekonekte… kontinye desine, travay ou sove.", "Reconnexion… continue à dessiner, ton travail est enregistré.", "Dib baa loo xiraya… sii wad sawirka, shaqadaada waa la kaydiyay.", "Đang kết nối lại… em cứ vẽ tiếp, bài của em đã được lưu.", "正在重新连接…请继续画，你的作品已保存。", "Reconectando… continue desenhando, seu trabalho está salvo."],
    ["Your work is on the projector. You cannot draw now.", "Tu trabajo está en el proyector. Ahora no puedes dibujar.", "عملك على جهاز العرض. لا يمكنك الرسم الآن.", "Travay ou sou pwojektè a. Ou pa ka desine kounye a.", "Ton travail est au projecteur. Tu ne peux pas dessiner maintenant.", "Shaqadaada waxay ku taal mashiinka muujiya. Hadda ma sawiri kartid.", "Bài của em đang chiếu lên màn hình. Lúc này em không vẽ được.", "你的作品正在投影。现在不能画。", "Seu trabalho está no projetor. Você não pode desenhar agora."],
    ["Answer sent. Wait for your teacher.", "Respuesta enviada. Espera a tu docente.", "تم إرسال الإجابة. انتظر معلمك.", "Repons voye. Tann pwofesè ou a.", "Réponse envoyée. Attends ton enseignant.", "Jawaabta waa la diray. Sug macallinkaaga.", "Đã gửi câu trả lời. Hãy đợi thầy/cô.", "答案已发送。请等老师。", "Resposta enviada. Aguarde o seu professor."],
    ["Undo", "Deshacer", "تراجع", "Defèt", "Annuler", "Ka noqo", "Hoàn tác", "撤销", "Desfazer"],
    ["Redo", "Rehacer", "إعادة", "Refè", "Rétablir", "Dib u samee", "Làm lại", "重做", "Refazer"],
    ["Draw", "Dibujar", "ارسم", "Desine", "Dessiner", "Sawir", "Vẽ", "画", "Desenhar"],
    ["Eraser", "Borrador", "ممحاة", "Gonm", "Gomme", "Tirtire", "Tẩy", "橡皮", "Borracha"],
    ["Text", "Texto", "نص", "Tèks", "Texte", "Qoraal", "Chữ", "文字", "Texto"],
    ["Shapes", "Formas", "أشكال", "Fòm", "Formes", "Qaabab", "Hình", "形状", "Formas"],
    ["Select", "Seleccionar", "تحديد", "Chwazi", "Sélectionner", "Dooro", "Chọn", "选择", "Selecionar"],
    ["Color", "Color", "اللون", "Koulè", "Couleur", "Midab", "Màu", "颜色", "Cor"],
    ["Pieces", "Piezas", "القطع", "Moso", "Pièces", "Qaybo", "Mảnh", "拼块", "Peças"],
    ["Leave this class", "Salir de esta clase", "مغادرة هذا الصف", "Kite klas sa a", "Quitter cette classe", "Ka bax fasalkan", "Rời lớp này", "离开这个班级", "Sair desta turma"],
    ["Leave this class? You can join again with your class code.", "¿Salir de esta clase? Puedes volver a unirte con el código de la clase.", "هل تريد مغادرة هذا الصف؟ يمكنك الانضمام مرة أخرى برمز الصف.", "Kite klas sa a? Ou ka antre ankò ak kòd klas ou a.", "Quitter cette classe ? Tu peux la rejoindre avec le code de la classe.", "Ma ka baxaysaa fasalkan? Waad dib ugu biiri kartaa koodhka fasalka.", "Rời lớp này? Em có thể vào lại bằng mã lớp.", "要离开这个班级吗？你可以用班级代码重新加入。", "Sair desta turma? Você pode entrar de novo com o código da turma."],
    ["Stay", "Quedarme", "البقاء", "Rete", "Rester", "Joog", "Ở lại", "留下", "Ficar"],
    ["Leave", "Salir", "مغادرة", "Kite", "Quitter", "Ka bax", "Rời", "离开", "Sair"],
    ["Time is up. Finish your thought.", "Se acabó el tiempo. Termina tu idea.", "انتهى الوقت. أنهِ فكرتك.", "Tan fini. Fini lide w la.", "Le temps est écoulé. Termine ton idée.", "Waqtigii waa dhamaaday. Dhammaystir fikradaada.", "Hết giờ. Hãy hoàn thành ý của em.", "时间到了。请完成你的想法。", "O tempo acabou. Termine sua ideia."],
    ["Paused", "En pausa", "متوقف مؤقتًا", "An poz", "En pause", "Hakad", "Tạm dừng", "已暂停", "Pausado"],
    ["Almost time", "Casi se acaba el tiempo", "اقترب الوقت", "Tan an prèske fini", "Bientôt fini", "Waqtigu wuu dhow yahay", "Sắp hết giờ", "快没时间了", "Quase acabando o tempo"],
    ["Cards to sort ({n})", "Tarjetas para ordenar ({n})", "بطاقات للفرز ({n})", "Kat pou klase ({n})", "Cartes à trier ({n})", "Kaararka la kala saarayo ({n})", "Thẻ cần phân loại ({n})", "待分类的卡片（{n}）", "Cartões para classificar ({n})"],
    ["Cards", "Tarjetas", "البطاقات", "Kat", "Cartes", "Kaararka", "Thẻ", "卡片", "Cartões"],
    ["I’m done", "Terminé", "انتهيت", "Mwen fini", "J’ai terminé", "Waan dhammeeyay", "Em xong rồi", "我完成了", "Terminei"],
    ["Done", "Listo", "تم", "Fini", "Terminé", "Waa dhammaaday", "Xong", "完成", "Pronto"],
    ["{n} of {m} placed", "{n} de {m} colocadas", "{n} من {m} موضوعة", "{n} sou {m} mete", "{n} sur {m} placées", "{n} ka mid ah {m} la dhigay", "Đã đặt {n}/{m}", "已放置 {n}/{m}", "{n} de {m} colocados"],
    ["Your answer was sent.", "Tu respuesta fue enviada.", "تم إرسال إجابتك.", "Repons ou voye.", "Ta réponse a été envoyée.", "Jawaabtaada waa la diray.", "Câu trả lời của em đã được gửi.", "你的答案已发送。", "Sua resposta foi enviada."],
    ["All cards are placed. Check your work. Then press “I’m done”.", "Todas las tarjetas están colocadas. Revisa tu trabajo. Luego toca “Terminé”.", "تم وضع كل البطاقات. راجع عملك. ثم اضغط «انتهيت».", "Tout kat yo mete. Tcheke travay ou. Apre sa peze “Mwen fini”.", "Toutes les cartes sont placées. Vérifie ton travail. Puis touche « J’ai terminé ».", "Dhammaan kaararka waa la dhigay. Hubi shaqadaada. Kadib taabo “Waan dhammeeyay”.", "Đã đặt hết các thẻ. Hãy kiểm tra bài. Rồi chạm “Em xong rồi”.", "所有卡片都放好了。请检查，然后点“我完成了”。", "Todos os cartões foram colocados. Confira seu trabalho. Depois toque em “Terminei”."],
    ["You got {n} of {m}", "Obtuviste {n} de {m}", "حصلت على {n} من {m}", "Ou jwenn {n} sou {m}", "Tu en as {n} sur {m}", "Waxaad heshay {n} ka mid ah {m}", "Em đúng {n}/{m}", "你答对了 {n}/{m}", "Você acertou {n} de {m}"],
    ["Goes in {lane}", "Va en {lane}", "مكانها في {lane}", "Li ale nan {lane}", "Va dans {lane}", "Waxay gashaa {lane}", "Thuộc {lane}", "应放在 {lane}", "Vai em {lane}"],
    ["Reset pieces", "Reiniciar piezas", "إعادة القطع", "Remete moso yo", "Remettre les pièces", "Dib u celi qaybaha", "Đặt lại các mảnh", "重置拼块", "Reiniciar peças"],
    ["{n} of {m} pieces moved", "{n} de {m} piezas movidas", "{n} من {m} قطع تم تحريكها", "{n} sou {m} moso deplase", "{n} pièces sur {m} déplacées", "{n} ka mid ah {m} qaybood ayaa la dhaqaajiyay", "Đã di chuyển {n}/{m} mảnh", "已移动 {n}/{m} 个拼块", "{n} de {m} peças movidas"],
    ["Hide", "Ocultar", "إخفاء", "Kache", "Masquer", "Qari", "Ẩn", "隐藏", "Ocultar"],
    ["Show", "Mostrar", "إظهار", "Montre", "Afficher", "Muuji", "Hiện", "显示", "Mostrar"],
    ["This class has ended. Your teacher will tell you when to join again.", "Esta clase terminó. Tu docente te dirá cuándo volver a unirte.", "انتهى هذا الصف. سيخبرك معلمك متى تنضم مرة أخرى.", "Klas sa a fini. Pwofesè ou a ap di ou kilè pou ou antre ankò.", "Cette classe est terminée. Ton enseignant te dira quand la rejoindre à nouveau.", "Fasalkan wuu dhammaaday. Macallinkaaga ayaa kuu sheegi doona goorta aad dib ugu biiri karto.", "Lớp này đã kết thúc. Thầy/cô sẽ báo khi nào em vào lại.", "这节课已结束。老师会告诉你什么时候再加入。", "Esta turma terminou. Seu professor dirá quando você poderá entrar de novo."],
    ["Going back to your class…", "Volviendo a tu clase…", "جارٍ العودة إلى صفك…", "N ap retounen nan klas ou a…", "Retour dans ta classe…", "Waxaa lagugu celinayaa fasalkaaga…", "Đang quay lại lớp của em…", "正在回到你的班级…", "Voltando para a sua turma…"],
    ["Language", "Idioma", "اللغة", "Lang", "Langue", "Luqadda", "Ngôn ngữ", "语言", "Idioma"],
    ["English", "Inglés", "الإنجليزية", "Anglè", "Anglais", "Ingiriis", "Tiếng Anh", "英语", "Inglês"],
    ["Show English too", "Mostrar también en inglés", "أظهر الإنجليزية أيضًا", "Montre Anglè tou", "Afficher aussi en anglais", "Muuji Ingiriisiga sidoo kale", "Hiện cả tiếng Anh", "同时显示英文", "Mostrar também em inglês"],
    ["Read aloud", "Leer en voz alta", "اقرأ بصوت عالٍ", "Li byen fò", "Lire à voix haute", "Sii akhri codka", "Đọc to", "朗读", "Ler em voz alta"],
    ["Stop reading", "Dejar de leer", "إيقاف القراءة", "Sispann li", "Arrêter la lecture", "Jooji akhriska", "Dừng đọc", "停止朗读", "Parar de ler"],
    ["Your teacher has not added a translation for this question yet.", "Tu docente aún no agregó una traducción para esta pregunta.", "لم يضف معلمك ترجمة لهذا السؤال بعد.", "Pwofesè ou poko mete yon tradiksyon pou kesyon sa a.", "Ton enseignant n’a pas encore ajouté de traduction pour cette question.", "Macallinkaagu weli ma darin tarjumaad su’aashan.", "Thầy/cô chưa thêm bản dịch cho câu hỏi này.", "老师还没有为这道题添加翻译。", "Seu professor ainda não adicionou uma tradução para esta pergunta."],
    ["This device has no voice for this language.", "Este dispositivo no tiene voz para este idioma.", "هذا الجهاز لا يحتوي على صوت لهذه اللغة.", "Aparèy sa a pa gen vwa pou lang sa a.", "Cet appareil n’a pas de voix pour cette langue.", "Qalabkan ma laha codka luqaddan.", "Thiết bị này không có giọng đọc cho ngôn ngữ này.", "此设备没有这种语言的语音。", "Este dispositivo não tem voz para este idioma."],
  ];
  const UI = {}; CODES.forEach((c, i) => { UI[c] = {}; ROWS.forEach(r => { UI[c][r[0]] = r[i + 1]; }); });
  const KEYS = ROWS.map(r => r[0]);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // a key with {n} in it becomes a pattern: "Goes in {lane}" -> /^Goes in (.+)$/ with the names in order
  const TEMPL = KEYS.filter(k => /\{\w+\}/.test(k)).map(k => { const names = []; const re = new RegExp('^' + esc(k).replace(/\\\{(\w+)\\\}/g, (_, n) => { names.push(n); return '(.+?)'; }) + '$'); return { k, re, names }; });
  const PLAIN = new Set(KEYS.filter(k => !/\{\w+\}/.test(k)));
  const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

  let code = store.get('do_lang') || 'en', both = store.get('do_lang_both') === '1', raw = null; const subs = [];
  if (code !== 'en' && !SK.lang(code)) code = 'en';
  const info = c => (c === 'en' ? { code: 'en', en: 'English', own: 'English', speech: 'en-US' } : SK.lang(c));
  const fill = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (_, n) => (v[n] == null ? '' : v[n])) : s);
  // the page's own words in the chosen language; English (or the English key) when there is no translation
  const t = (en, v) => fill((UI[code] && UI[code][en]) || en, v);
  const dirOf = c => (info(c) && info(c).dir) || 'ltr';

  // ---- the question ----
  // Which languages this student can pick: English, every language the page itself is written in, and any language this question was translated into.
  function options(q) {
    const have = new Set(['en', ...SK.LANGS.filter(l => l.ui).map(l => l.code), ...(q && q.tr ? Object.keys(q.tr) : [])]);
    return [info('en'), ...SK.LANGS.filter(l => have.has(l.code))];
  }
  // true when the question has words in the chosen language
  const has = q => !!(q && q.tr && q.tr[code]);
  // A copy of the question with the chosen language's words swapped in. Anything the teacher left blank stays English.
  function view(q) {
    if (!q || code === 'en') return q;
    const e = q.tr && q.tr[code], note = '<div class="en2 miss">' + fill(t('Your teacher has not added a translation for this question yet.'), null) + '</div>';
    if (!e) return q.question && SK.plain(q.question).trim() ? { ...q, question: q.question + note } : q;
    const two = (en, tr) => (tr ? (both ? tr + ' (' + en + ')' : tr) : en);
    const v = { ...q };
    v.question = e.q ? (both ? e.q + '<div class="en2">' + q.question + '</div>' : e.q) : q.question;
    if (q.kind === 'sort' && q.sort) v.sort = { ...q.sort, lanes: q.sort.lanes.map(l => ({ ...l, name: two(l.name, e.lanes && e.lanes[l.id]) })), cards: q.sort.cards.map(c => ({ ...c, text: two(c.text, e.cards && e.cards[c.id]) })) };
    if (q.model) v.model = { ...q.model, pieces: q.model.pieces.map(p => ({ ...p, label: two(p.label, e.pieces && e.pieces[p.id]) })) };
    return v;
  }

  // ---- the page's own words: swap exact English strings ----
  const SKIP = '#q, .nc, #pcl, #pick, #tm, script, style, textarea, canvas, #langpanel .lopt';
  const TX = new WeakMap(); // text node -> { k, v } the English key and its values
  const AT = new WeakMap(); // element -> { attr: { k, v } }
  const ATTRS = ['aria-label', 'title', 'placeholder'];
  const lookup = s => {
    if (PLAIN.has(s)) return { k: s };
    for (const T of TEMPL) { const m = T.re.exec(s); if (m) { const v = {}; T.names.forEach((n, i) => { v[n] = m[i + 1]; }); return { k: T.k, v }; } }
    return null;
  };
  const inSkip = n => { const el = n.nodeType === 1 ? n : n.parentElement; return !el || !!el.closest(SKIP); };
  function fixText(n) {
    if (n.nodeType !== 3 || inSkip(n)) return;
    const val = n.nodeValue, tr = val.trim(); if (!tr) return;
    const was = TX.get(n);
    if (was && was.out === tr) { const want = t(was.k, was.v); if (want !== tr) { n.nodeValue = val.replace(tr, () => want); was.out = want; } return; } // already ours: only a language change needs more
    const hit = lookup(tr); if (!hit) { TX.delete(n); return; }
    const out = t(hit.k, hit.v); TX.set(n, { ...hit, out });
    if (out !== tr) n.nodeValue = val.replace(tr, () => out);
  }
  function fixAttrs(el) {
    if (el.nodeType !== 1 || inSkip(el)) return;
    ATTRS.forEach(a => {
      if (!el.hasAttribute(a)) return;
      const val = el.getAttribute(a), was = (AT.get(el) || {})[a];
      if (was && was.out === val) { const want = t(was.k, was.v); if (want !== val) { el.setAttribute(a, want); was.out = want; } return; }
      const hit = lookup(val.trim()); if (!hit) { if (was) delete AT.get(el)[a]; return; }
      const out = t(hit.k, hit.v), rec = AT.get(el) || {}; rec[a] = { ...hit, out }; AT.set(el, rec);
      if (out !== val) el.setAttribute(a, out);
    });
  }
  function scan(root) {
    if (!root) return;
    if (root.nodeType === 3) return fixText(root);
    if (root.nodeType !== 1 || inSkip(root)) return;
    fixAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) fixText(n); else fixAttrs(n); }
  }
  let mo = null;
  function watch(root) {
    scan(root);
    mo = new MutationObserver(list => list.forEach(r => {
      if (r.type === 'characterData') fixText(r.target);
      else if (r.type === 'attributes') fixAttrs(r.target);
      else r.addedNodes.forEach(scan);
    }));
    mo.observe(root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRS });
  }

  // ---- state ----
  function apply() {
    const d = document.documentElement;
    d.setAttribute('lang', code === 'en' ? 'en' : code); // what a screen reader and the browser's own spell-check read the page as
    document.body.classList.toggle('rtl', dirOf(code) === 'rtl');
    d.style.setProperty('--t-hide', JSON.stringify(t('Hide'))); d.style.setProperty('--t-show', JSON.stringify(t('Show')));
    scan(document.body);
    subs.forEach(f => f(code, both));
  }
  function set(c, keep) {
    if (c !== 'en' && !SK.lang(c)) c = 'en';
    code = c; store.set('do_lang', code); apply();
  }
  function setBoth(on) { both = !!on; store.set('do_lang_both', both ? '1' : '0'); apply(); }

  // ---- read aloud: the browser's own voices; nothing is sent anywhere ----
  const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  const base = c => String(c || 'en').toLowerCase().split('-')[0];
  function voiceFor(c) {
    if (!synth) return null; const sp = info(c).speech, vs = synth.getVoices();
    return vs.find(v => v.lang.toLowerCase() === sp.toLowerCase()) || vs.find(v => base(v.lang) === base(sp)) || null;
  }
  // false when this device has no voice for the language (a list that has not loaded yet is given the benefit of the doubt)
  const canSpeak = c => !!synth && (synth.getVoices().length === 0 || !!voiceFor(c || code));
  // the words to read: the question, then the lanes and cards, in the chosen language and without the English
  function readText(q) {
    if (!q) return ''; const e = code !== 'en' && q.tr && q.tr[code], P = [SK.plain(e && e.q ? e.q : q.question).replace(/\s+/g, ' ').trim()];
    if (q.kind === 'sort' && q.sort) { P.push(q.sort.lanes.map(l => (e && e.lanes && e.lanes[l.id]) || l.name).join('. ')); P.push(q.sort.cards.map(c => (e && e.cards && e.cards[c.id]) || c.text).join('. ')); }
    if (q.model) P.push(q.model.pieces.map(p => (e && e.pieces && e.pieces[p.id]) || p.label).join('. '));
    return P.filter(Boolean).join('. ').replace(/\.\s*\./g, '.');
  }
  let speaking = false, onSpeak = () => {};
  function speak(text) {
    if (!synth || !text) return false;
    synth.cancel(); const u = new SpeechSynthesisUtterance(text), v = voiceFor(code);
    u.lang = info(code).speech; if (v) u.voice = v; u.rate = .9;
    u.onend = u.onerror = () => { speaking = false; onSpeak(false); };
    speaking = true; onSpeak(true); synth.speak(u); return true;
  }
  const stop = () => { if (synth) synth.cancel(); speaking = false; onSpeak(false); };

  return {
    t, options, has, view, info, dirOf, scan, watch, readText, speak, stop, canSpeak,
    get code() { return code; }, get both() { return both; }, get speaking() { return speaking; },
    setQ(q) { raw = q; }, get raw() { return raw; },
    set, setBoth, onChange: f => subs.push(f), onSpeak: f => { onSpeak = f; },
    apply, UI, KEYS, TEMPL,
  };
})();
