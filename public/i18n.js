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
    // test mode (teststu.js)
    ["Test questions", "Preguntas del examen", "أسئلة الاختبار", "Kesyon egzamen an", "Questions du contrôle", "Su’aalaha imtixaanka", "Các câu hỏi bài kiểm tra", "测验题目", "Perguntas da prova"],
    ["Previous question", "Pregunta anterior", "السؤال السابق", "Kesyon anvan an", "Question précédente", "Su’aasha hore", "Câu trước", "上一题", "Pergunta anterior"],
    ["Next question", "Pregunta siguiente", "السؤال التالي", "Pwochen kesyon", "Question suivante", "Su’aasha xigta", "Câu tiếp theo", "下一题", "Próxima pergunta"],
    ["Question {n} of {m}", "Pregunta {n} de {m}", "السؤال {n} من {m}", "Kesyon {n} sou {m}", "Question {n} sur {m}", "Su’aasha {n} ee {m}", "Câu {n}/{m}", "第 {n} 题，共 {m} 题", "Pergunta {n} de {m}"],
    ["Question {n} of {m}, answered", "Pregunta {n} de {m}, respondida", "السؤال {n} من {m}، تمت الإجابة", "Kesyon {n} sou {m}, reponn", "Question {n} sur {m}, répondue", "Su’aasha {n} ee {m}, waa la jawaabay", "Câu {n}/{m}, đã trả lời", "第 {n} 题，共 {m} 题，已作答", "Pergunta {n} de {m}, respondida"],
    ["Hand in", "Entregar", "تسليم", "Remèt", "Rendre", "Dhiib", "Nộp bài", "交卷", "Entregar"],
    ["{n} point", "{n} punto", "{n} نقطة", "{n} pwen", "{n} point", "{n} dhibic", "{n} điểm", "{n} 分", "{n} ponto"],
    ["{n} points", "{n} puntos", "{n} نقاط", "{n} pwen", "{n} points", "{n} dhibcood", "{n} điểm", "{n} 分", "{n} pontos"],
    ["Hand in your test?", "¿Entregar tu examen?", "هل تريد تسليم اختبارك؟", "Remèt egzamen ou a?", "Rendre ton contrôle ?", "Ma dhiibaysaa imtixaankaaga?", "Nộp bài kiểm tra?", "要交卷吗？", "Entregar sua prova?"],
    ["{n} question has no answer yet.", "{n} pregunta todavía no tiene respuesta.", "{n} سؤال لم تتم الإجابة عنه بعد.", "{n} kesyon poko gen repons.", "{n} question n’a pas encore de réponse.", "{n} su’aal weli jawaab ma leh.", "Còn {n} câu chưa trả lời.", "还有 {n} 道题没有作答。", "{n} pergunta ainda não tem resposta."],
    ["{n} questions have no answer yet.", "{n} preguntas todavía no tienen respuesta.", "{n} أسئلة لم تتم الإجابة عنها بعد.", "{n} kesyon poko gen repons.", "{n} questions n’ont pas encore de réponse.", "{n} su’aalood weli jawaab ma leh.", "Còn {n} câu chưa trả lời.", "还有 {n} 道题没有作答。", "{n} perguntas ainda não têm resposta."],
    ["You answered every question.", "Respondiste todas las preguntas.", "أجبت عن كل الأسئلة.", "Ou reponn tout kesyon yo.", "Tu as répondu à toutes les questions.", "Waxaad ka jawaabtay su’aal kasta.", "Em đã trả lời hết các câu hỏi.", "你已回答了所有题目。", "Você respondeu todas as perguntas."],
    ["You cannot change your answers after you hand in.", "No podrás cambiar tus respuestas después de entregar.", "لا يمكنك تغيير إجاباتك بعد التسليم.", "Ou pa ka chanje repons ou yo apre ou remèt.", "Tu ne pourras plus changer tes réponses après avoir rendu.", "Ma beddeli kartid jawaabahaaga marka aad dhiibto kadib.", "Sau khi nộp, em không thể sửa câu trả lời.", "交卷后就不能再改答案了。", "Você não poderá mudar suas respostas depois de entregar."],
    ["Keep working", "Seguir trabajando", "متابعة العمل", "Kontinye travay", "Continuer", "Sii shaqee", "Làm tiếp", "继续作答", "Continuar trabalhando"],
    ["Your test is handed in.", "Entregaste tu examen.", "تم تسليم اختبارك.", "Ou remèt egzamen ou a.", "Ton contrôle est rendu.", "Imtixaankaaga waa la dhiibay.", "Em đã nộp bài kiểm tra.", "你已交卷。", "Sua prova foi entregue."],
    ["Your score", "Tu puntuación", "درجتك", "Nòt ou", "Ton score", "Dhibcahaaga", "Điểm của em", "你的得分", "Sua nota"],
    ["Your teacher is still grading your drawing. Your score will show here when it is ready.", "Tu docente todavía está corrigiendo tu dibujo. Tu puntuación aparecerá aquí cuando esté lista.", "ما زال معلمك يصحح رسمك. ستظهر درجتك هنا عندما تكون جاهزة.", "Pwofesè ou a ap korije desen ou a toujou. Nòt ou ap parèt la lè li pare.", "Ton enseignant corrige encore ton dessin. Ton score s’affichera ici quand il sera prêt.", "Macallinkaagu weli wuu sixayaa sawirkaaga. Dhibcahaagu halkan ayay ka muuqan doonaan marka ay diyaar noqdaan.", "Thầy/cô vẫn đang chấm bài vẽ của em. Điểm sẽ hiện ở đây khi có.", "老师还在批改你的画。分数出来后会显示在这里。", "Seu professor ainda está corrigindo seu desenho. Sua nota vai aparecer aqui quando estiver pronta."],
    ["Keep this page open.", "Deja esta página abierta.", "اترك هذه الصفحة مفتوحة.", "Kite paj sa a louvri.", "Laisse cette page ouverte.", "Boggan furan u daa.", "Hãy để trang này mở.", "请不要关闭这个页面。", "Deixe esta página aberta."],
    ["Your teacher has your test.", "Tu docente ya tiene tu examen.", "اختبارك الآن عند معلمك.", "Pwofesè ou a gen egzamen ou a.", "Ton enseignant a reçu ton contrôle.", "Macallinkaaga ayaa haya imtixaankaaga.", "Thầy/cô đã nhận bài của em.", "老师已经收到你的试卷。", "Seu professor já recebeu sua prova."],
    ["You can close this page.", "Puedes cerrar esta página.", "يمكنك إغلاق هذه الصفحة.", "Ou ka fèmen paj sa a.", "Tu peux fermer cette page.", "Waad xiri kartaa boggan.", "Em có thể đóng trang này.", "你可以关闭这个页面了。", "Você pode fechar esta página."],
    // sorting by keyboard or screen reader (sortstu.js)
    ["In {lane}.", "En {lane}.", "في {lane}.", "Nan {lane}.", "Dans {lane}.", "Waxay ku jirtaa {lane}.", "Ở {lane}.", "在 {lane}。", "Em {lane}."],
    ["Not placed yet.", "Todavía no está colocada.", "لم توضع بعد.", "Poko mete.", "Pas encore placée.", "Weli lama dhigin.", "Chưa đặt.", "还没放。", "Ainda não colocado."],
    ["Picked up. Choose a lane, or press 1 to {n}.", "Tarjeta tomada. Elige una columna o pulsa del 1 al {n}.", "تم الالتقاط. اختر عمودًا، أو اضغط من 1 إلى {n}.", "Ou pran l. Chwazi yon kolòn, oswa peze 1 rive {n}.", "Carte prise. Choisis une colonne, ou appuie de 1 à {n}.", "Waa la qaaday. Dooro saf, ama riix 1 ilaa {n}.", "Đã nhặt thẻ. Chọn một cột, hoặc bấm 1 đến {n}.", "已拿起。选一栏，或按 1 到 {n}。", "Cartão pego. Escolha uma coluna ou aperte de 1 a {n}."],
    ["Press Enter to pick it up.", "Pulsa Enter para tomarla.", "اضغط Enter لالتقاطها.", "Peze Enter pou pran l.", "Appuie sur Entrée pour la prendre.", "Riix Enter si aad u qaadato.", "Bấm Enter để nhặt thẻ.", "按 Enter 拿起它。", "Aperte Enter para pegá-lo."],
    ["Put the picked-up card in {lane}", "Pon la tarjeta en {lane}", "ضع البطاقة في {lane}", "Mete kat ou pran an nan {lane}", "Pose la carte dans {lane}", "Dhig kaarka aad qaadatay {lane}", "Đặt thẻ đã nhặt vào {lane}", "把拿起的卡片放进 {lane}", "Coloque o cartão em {lane}"],
    ["{lane}. Pick up a card first.", "{lane}. Primero toma una tarjeta.", "{lane}. التقط بطاقة أولًا.", "{lane}. Pran yon kat anvan.", "{lane}. Prends d’abord une carte.", "{lane}. Marka hore qaado kaar.", "{lane}. Hãy nhặt một thẻ trước.", "{lane}。请先拿起一张卡片。", "{lane}. Primeiro pegue um cartão."],
    ["Pick up a card first.", "Primero toma una tarjeta.", "التقط بطاقة أولًا.", "Pran yon kat anvan.", "Prends d’abord une carte.", "Marka hore qaado kaar.", "Hãy nhặt một thẻ trước.", "请先拿起一张卡片。", "Primeiro pegue um cartão."],
    ["the pile", "el montón", "الكومة", "pil la", "la pile", "tuulmada kaararka", "chồng thẻ", "卡片堆", "a pilha"],
    ["Placed {card} in {lane}.", "Pusiste {card} en {lane}.", "وضعت {card} في {lane}.", "Ou mete {card} nan {lane}.", "{card} placée dans {lane}.", "Waxaad {card} dhigtay {lane}.", "Đã đặt {card} vào {lane}.", "已把 {card} 放进 {lane}。", "Você colocou {card} em {lane}."],
    ["Placed {card} back in the pile.", "Devolviste {card} al montón.", "أعدت {card} إلى الكومة.", "Ou remete {card} nan pil la.", "{card} remise dans la pile.", "Waxaad {card} dib ugu celisay tuulmada.", "Đã trả {card} về chồng thẻ.", "已把 {card} 放回卡片堆。", "Você devolveu {card} para a pilha."],
    ["{n} left to sort.", "Quedan {n} por ordenar.", "بقي {n} للفرز.", "Rete {n} pou klase.", "Encore {n} à trier.", "{n} ayaa haray in la kala saaro.", "Còn {n} thẻ cần phân loại.", "还剩 {n} 张要分类。", "Faltam {n} para classificar."],
    ["All cards placed. Press I’m done when you are ready.", "Todas las tarjetas están colocadas. Pulsa Terminé cuando estés listo.", "تم وضع كل البطاقات. اضغط «انتهيت» عندما تكون جاهزًا.", "Tout kat yo mete. Peze Mwen fini lè ou pare.", "Toutes les cartes sont placées. Appuie sur J’ai terminé quand tu es prêt.", "Dhammaan kaararka waa la dhigay. Riix Waan dhammeeyay marka aad diyaar tahay.", "Đã đặt hết thẻ. Bấm Em xong rồi khi em sẵn sàng.", "卡片都放好了。准备好后按“我完成了”。", "Todos os cartões foram colocados. Aperte Terminei quando estiver pronto."],
    ["Picked up {card}. Choose a lane, or press 1 to {n}.", "Tomaste {card}. Elige una columna o pulsa del 1 al {n}.", "التقطت {card}. اختر عمودًا، أو اضغط من 1 إلى {n}.", "Ou pran {card}. Chwazi yon kolòn, oswa peze 1 rive {n}.", "{card} prise. Choisis une colonne, ou appuie de 1 à {n}.", "Waxaad qaadatay {card}. Dooro saf, ama riix 1 ilaa {n}.", "Đã nhặt {card}. Chọn một cột, hoặc bấm 1 đến {n}.", "已拿起 {card}。选一栏，或按 1 到 {n}。", "Você pegou {card}. Escolha uma coluna ou aperte de 1 a {n}."],
    ["Put {card} down.", "Soltaste {card}.", "وضعت {card} جانبًا.", "Ou depoze {card}.", "{card} reposée.", "Waxaad dhigtay {card}.", "Đã đặt {card} xuống.", "已放下 {card}。", "Você soltou {card}."],
    ["Put the card down.", "Soltaste la tarjeta.", "وضعت البطاقة جانبًا.", "Ou depoze kat la.", "Carte reposée.", "Waxaad dhigtay kaarka.", "Đã đặt thẻ xuống.", "已放下卡片。", "Você soltou o cartão."],
    // pieces (modelstu.js)
    ["Pieces are locked while you draw. Choose Pieces to move them.", "Las piezas están bloqueadas mientras dibujas. Elige Piezas para moverlas.", "القطع مقفلة أثناء الرسم. اختر «القطع» لتحريكها.", "Moso yo bloke pandan w ap desine. Chwazi Moso pou deplase yo.", "Les pièces sont bloquées pendant que tu dessines. Choisis Pièces pour les déplacer.", "Qaybaha waa xiran yihiin inta aad sawirayso. Dooro Qaybo si aad u dhaqaajiso.", "Các mảnh bị khóa khi em đang vẽ. Chọn Mảnh để di chuyển chúng.", "画画时拼块是锁定的。选“拼块”来移动它们。", "As peças ficam travadas enquanto você desenha. Escolha Peças para movê-las."],
    ["Turn {piece} left", "Girar {piece} a la izquierda", "أدر {piece} إلى اليسار", "Vire {piece} a goch", "Tourner {piece} à gauche", "U wareeji {piece} bidix", "Xoay {piece} sang trái", "向左转 {piece}", "Girar {piece} para a esquerda"],
    ["Turn {piece} right", "Girar {piece} a la derecha", "أدر {piece} إلى اليمين", "Vire {piece} a dwat", "Tourner {piece} à droite", "U wareeji {piece} midig", "Xoay {piece} sang phải", "向右转 {piece}", "Girar {piece} para a direita"],
    ["{piece} (moved).", "{piece} (movida).", "{piece} (تم تحريكها).", "{piece} (deplase).", "{piece} (déplacée).", "{piece} (waa la dhaqaajiyay).", "{piece} (đã di chuyển).", "{piece}（已移动）。", "{piece} (movida)."],
    ["{piece} (not moved yet).", "{piece} (todavía sin mover).", "{piece} (لم تُحرَّك بعد).", "{piece} (poko deplase).", "{piece} (pas encore déplacée).", "{piece} (weli lama dhaqaajin).", "{piece} (chưa di chuyển).", "{piece}（还没移动）。", "{piece} (ainda não movida)."],
    ["Use the arrow keys to move it.", "Usa las flechas para moverla.", "استخدم مفاتيح الأسهم لتحريكها.", "Sèvi ak flèch yo pou deplase l.", "Utilise les flèches pour la déplacer.", "Isticmaal furayaasha fallaarta si aad u dhaqaajiso.", "Dùng các phím mũi tên để di chuyển.", "用方向键移动它。", "Use as setas para movê-la."],
    ["It can turn: press [ or ] to turn it. It faces {n} degrees.", "Se puede girar: pulsa [ o ] para girarla. Está a {n} grados.", "يمكن تدويرها: اضغط [ أو ] لتدويرها. اتجاهها {n} درجة.", "Li ka vire: peze [ oswa ] pou vire l. Li nan {n} degre.", "Elle peut tourner : appuie sur [ ou ] pour la tourner. Elle est à {n} degrés.", "Way wareegi kartaa: riix [ ama ] si aad u wareejiso. Waxay u jeedaa {n} darajo.", "Có thể xoay: bấm [ hoặc ] để xoay. Đang ở {n} độ.", "可以旋转：按 [ 或 ] 旋转。现在是 {n} 度。", "Pode girar: aperte [ ou ] para girá-la. Está a {n} graus."],
    ["{piece} turned to {n} degrees.", "{piece} girada a {n} grados.", "تم تدوير {piece} إلى {n} درجة.", "{piece} vire nan {n} degre.", "{piece} tournée à {n} degrés.", "{piece} waxaa loo wareejiyay {n} darajo.", "Đã xoay {piece} đến {n} độ.", "{piece} 已转到 {n} 度。", "{piece} girada para {n} graus."],
    ["{piece} moved.", "{piece} movida.", "تم تحريك {piece}.", "{piece} deplase.", "{piece} déplacée.", "{piece} waa la dhaqaajiyay.", "Đã di chuyển {piece}.", "{piece} 已移动。", "{piece} movida."],
    ["{piece} moved into an outline.", "{piece} entró en un contorno.", "تم وضع {piece} في إطار.", "{piece} antre nan yon kontou.", "{piece} placée dans un contour.", "{piece} waxay gashay meel la sawiray.", "Đã đặt {piece} vào một khung viền.", "{piece} 已放进一个轮廓。", "{piece} encaixada em um contorno."],
    ["Pieces put back where they started.", "Las piezas volvieron a su lugar inicial.", "أُعيدت القطع إلى أماكنها الأولى.", "Moso yo retounen kote yo te ye.", "Les pièces sont revenues à leur place de départ.", "Qaybaha waxaa lagu celiyay meeshii ay ka bilaabmeen.", "Các mảnh đã về chỗ ban đầu.", "拼块已放回原处。", "As peças voltaram para o lugar inicial."],
    // join steps and the team pill (index.html)
    ["{n} open", "{n} libres", "{n} متاح", "{n} lib", "{n} libres", "{n} bannaan", "Còn {n} chỗ", "还有 {n} 个位置", "{n} livres"],
    ["full", "lleno", "ممتلئ", "plen", "complet", "buuxa", "đã đầy", "已满", "cheio"],
    ["in use", "en uso", "مستخدم", "deja pran", "déjà pris", "la isticmaalay", "đã có người", "已被使用", "em uso"],
    ["← Different class code", "← Otro código de clase", "→ رمز صف آخر", "← Lòt kòd klas", "← Autre code de classe", "← Koodh fasal kale", "← Mã lớp khác", "← 换一个班级代码", "← Outro código de turma"],
    ["← Back to teams", "← Volver a los equipos", "→ العودة إلى الفرق", "← Retounen nan ekip yo", "← Retour aux équipes", "← Dib ugu noqo kooxaha", "← Quay lại các đội", "← 返回小组", "← Voltar para as equipes"],
    ["{n} pts", "{n} pts", "{n} نقطة", "{n} pwen", "{n} pts", "{n} dhibcood", "{n} điểm", "{n} 分", "{n} pts"],
    // the page's other buttons, labels and drawing options (index.html)
    ["Time left", "Tiempo restante", "الوقت المتبقي", "Tan ki rete", "Temps restant", "Waqtiga haray", "Thời gian còn lại", "剩余时间", "Tempo restante"],
    ["Almost time. {n} seconds left.", "Casi se acaba el tiempo. Quedan {n} segundos.", "اقترب الوقت. بقيت {n} ثانية.", "Tan an prèske fini. Rete {n} segonn.", "Bientôt fini. Il reste {n} secondes.", "Waqtigu wuu dhow yahay. {n} ilbiriqsi ayaa haray.", "Sắp hết giờ. Còn {n} giây.", "快没时间了。还剩 {n} 秒。", "Quase acabando o tempo. Faltam {n} segundos."],
    ["Timer running. {t} left.", "Temporizador en marcha. Quedan {t}.", "المؤقت يعمل. بقي {t}.", "Revèy la ap mache. Rete {t}.", "Minuteur en marche. Il reste {t}.", "Saacaddu way socotaa. {t} ayaa haray.", "Đồng hồ đang chạy. Còn {t}.", "计时中。还剩 {t}。", "Cronômetro rodando. Faltam {t}."],
    ["Timer paused", "Temporizador en pausa", "المؤقت متوقف", "Revèy la an poz", "Minuteur en pause", "Saacadda waa hakad", "Đồng hồ tạm dừng", "计时器已暂停", "Cronômetro pausado"],
    ["Show or hide the question", "Mostrar u ocultar la pregunta", "إظهار السؤال أو إخفاؤه", "Montre oswa kache kesyon an", "Afficher ou masquer la question", "Muuji ama qari su’aasha", "Hiện hoặc ẩn câu hỏi", "显示或隐藏问题", "Mostrar ou ocultar a pergunta"],
    ["Class frozen", "Clase en pausa", "الصف متوقف مؤقتًا", "Klas la an poz", "Classe en pause", "Fasalka waa hakad", "Lớp đang tạm dừng", "全班暂停", "Turma em pausa"],
    ["Connected", "Conectado", "متصل", "Konekte", "Connecté", "Waa ku xiran yahay", "Đã kết nối", "已连接", "Conectado"],
    ["Connection", "Conexión", "الاتصال", "Koneksyon", "Connexion", "Xiriirka", "Kết nối", "连接", "Conexão"],
    ["Reconnecting…", "Reconectando…", "جارٍ إعادة الاتصال…", "N ap rekonekte…", "Reconnexion…", "Dib baa loo xiraya…", "Đang kết nối lại…", "正在重新连接…", "Reconectando…"],
    ["Move pieces", "Mover piezas", "تحريك القطع", "Deplase moso yo", "Déplacer les pièces", "Dhaqaaji qaybaha", "Di chuyển mảnh", "移动拼块", "Mover peças"],
    ["Move the pieces", "Mover las piezas", "حرّك القطع", "Deplase moso yo", "Déplacer les pièces", "Dhaqaaji qaybaha", "Di chuyển các mảnh", "移动拼块", "Mover as peças"],
    ["Pieces to place. Use the arrow keys to move the piece you are on.", "Piezas para colocar. Usa las flechas para mover la pieza en la que estás.", "قطع لوضعها. استخدم مفاتيح الأسهم لتحريك القطعة التي أنت عليها.", "Moso pou mete. Sèvi ak flèch yo pou deplase moso ou sou li a.", "Pièces à placer. Utilise les flèches pour déplacer la pièce choisie.", "Qaybo la dhigayo. Isticmaal furayaasha fallaarta si aad u dhaqaajiso qaybta aad joogto.", "Các mảnh cần đặt. Dùng phím mũi tên để di chuyển mảnh em đang chọn.", "要放的拼块。用方向键移动当前的拼块。", "Peças para colocar. Use as setas para mover a peça em que você está."],
    ["Turn left", "Girar a la izquierda", "أدر إلى اليسار", "Vire a goch", "Tourner à gauche", "U wareeji bidix", "Xoay trái", "向左转", "Girar para a esquerda"],
    ["Turn right", "Girar a la derecha", "أدر إلى اليمين", "Vire a dwat", "Tourner à droite", "U wareeji midig", "Xoay phải", "向右转", "Girar para a direita"],
    ["↺ Turn left", "↺ Girar a la izquierda", "↺ أدر إلى اليسار", "↺ Vire a goch", "↺ Tourner à gauche", "↺ U wareeji bidix", "↺ Xoay trái", "↺ 向左转", "↺ Girar para a esquerda"],
    ["Turn right ↻", "Girar a la derecha ↻", "أدر إلى اليمين ↻", "Vire a dwat ↻", "Tourner à droite ↻", "U wareeji midig ↻", "Xoay phải ↻", "向右转 ↻", "Girar para a direita ↻"],
    ["Pen", "Lápiz", "قلم", "Plim", "Stylo", "Qalin", "Bút", "笔", "Caneta"],
    ["Options", "Opciones", "خيارات", "Opsyon", "Options", "Doorashooyin", "Tùy chọn", "选项", "Opções"],
    ["Type your text", "Escribe tu texto", "اكتب نصك", "Tape tèks ou", "Écris ton texte", "Qor qoraalkaaga", "Nhập chữ của em", "输入你的文字", "Digite seu texto"],
    ["Delete", "Borrar", "حذف", "Efase", "Supprimer", "Tirtir", "Xóa", "删除", "Apagar"],
    ["Duplicate", "Duplicar", "تكرار", "Kopye", "Dupliquer", "Nuqul samee", "Nhân đôi", "复制", "Duplicar"],
    ["Bring to front", "Traer al frente", "إحضار إلى الأمام", "Mete devan", "Mettre devant", "Hore u keen", "Đưa lên trước", "移到最前", "Trazer para frente"],
    ["Where you are on the page", "Dónde estás en la página", "مكانك في الصفحة", "Kote ou ye sou paj la", "Où tu es sur la page", "Halka aad ka joogto bogga", "Vị trí của em trên trang", "你在页面上的位置", "Onde você está na página"],
    ["Move the page", "Mover la página", "حرّك الصفحة", "Deplase paj la", "Déplacer la page", "Dhaqaaji bogga", "Di chuyển trang", "移动页面", "Mover a página"],
    ["Move view", "Mover la vista", "تحريك العرض", "Deplase vi a", "Déplacer la vue", "Dhaqaaji muuqaalka", "Di chuyển khung nhìn", "移动视图", "Mover a visão"],
    ["Zoom out", "Alejar", "تصغير", "Rapetise", "Dézoomer", "Yaree", "Thu nhỏ", "缩小", "Diminuir o zoom"],
    ["Fit the page", "Ajustar la página", "ملاءمة الصفحة", "Ajiste paj la", "Ajuster la page", "Ku habee bogga", "Vừa trang", "适合页面", "Ajustar a página"],
    ["Zoom in", "Acercar", "تكبير", "Grandi", "Zoomer", "Weyneey", "Phóng to", "放大", "Aumentar o zoom"],
    ["Zoom", "Zoom", "التكبير", "Zoum", "Zoom", "Weyneyn", "Thu phóng", "缩放", "Zoom"],
    ["Black", "Negro", "أسود", "Nwa", "Noir", "Madow", "Đen", "黑色", "Preto"],
    ["Gray", "Gris", "رمادي", "Gri", "Gris", "Cawl", "Xám", "灰色", "Cinza"],
    ["Red", "Rojo", "أحمر", "Wouj", "Rouge", "Casaan", "Đỏ", "红色", "Vermelho"],
    ["Orange", "Naranja", "برتقالي", "Zoranj", "Orange", "Oranji", "Cam", "橙色", "Laranja"],
    ["Yellow", "Amarillo", "أصفر", "Jòn", "Jaune", "Jaalle", "Vàng", "黄色", "Amarelo"],
    ["Light green", "Verde claro", "أخضر فاتح", "Vèt klè", "Vert clair", "Cagaar khafiif ah", "Xanh lá nhạt", "浅绿色", "Verde-claro"],
    ["Green", "Verde", "أخضر", "Vèt", "Vert", "Cagaar", "Xanh lá", "绿色", "Verde"],
    ["Light blue", "Celeste", "أزرق فاتح", "Ble klè", "Bleu clair", "Buluug khafiif ah", "Xanh dương nhạt", "浅蓝色", "Azul-claro"],
    ["Blue", "Azul", "أزرق", "Ble", "Bleu", "Buluug", "Xanh dương", "蓝色", "Azul"],
    ["Purple", "Morado", "بنفسجي", "Vyolèt", "Violet", "Moof", "Tím", "紫色", "Roxo"],
    ["Pink", "Rosa", "وردي", "Woz", "Rose", "Casaan khafiif ah", "Hồng", "粉色", "Rosa"],
    ["Brown", "Marrón", "بني", "Mawon", "Marron", "Bunni", "Nâu", "棕色", "Marrom"],
    ["Drag a piece to where you think it goes. Choose Draw or Shapes to draw on top of the pieces.", "Arrastra una pieza a donde crees que va. Elige Dibujar o Formas para dibujar encima de las piezas.", "اسحب قطعة إلى المكان الذي تظن أنها تذهب إليه. اختر «ارسم» أو «أشكال» للرسم فوق القطع.", "Trennen yon moso kote ou panse li ale. Chwazi Desine oswa Fòm pou desine sou moso yo.", "Fais glisser une pièce là où tu penses qu’elle va. Choisis Dessiner ou Formes pour dessiner par-dessus.", "Jiid qayb meesha aad u malaynayso inay gasho. Dooro Sawir ama Qaabab si aad dusha qaybaha uga sawirto.", "Kéo một mảnh đến chỗ em nghĩ là đúng. Chọn Vẽ hoặc Hình để vẽ lên trên các mảnh.", "把拼块拖到你认为它该放的地方。选“画”或“形状”可以在拼块上面画。", "Arraste uma peça para onde você acha que ela vai. Escolha Desenhar ou Formas para desenhar por cima das peças."],
    ["Drag to move the page. Use two fingers to move and zoom at any time.", "Arrastra para mover la página. Usa dos dedos para mover y hacer zoom cuando quieras.", "اسحب لتحريك الصفحة. استخدم إصبعين للتحريك والتكبير في أي وقت.", "Trennen pou deplase paj la. Sèvi ak de dwèt pou deplase ak zoume nenpòt ki lè.", "Fais glisser pour déplacer la page. Utilise deux doigts pour déplacer et zoomer à tout moment.", "Jiid si aad bogga u dhaqaajiso. Isticmaal laba farood si aad u dhaqaajiso oo u weyneyso wakhti kasta.", "Kéo để di chuyển trang. Dùng hai ngón tay để di chuyển và thu phóng bất cứ lúc nào.", "拖动来移动页面。随时可以用两根手指移动和缩放。", "Arraste para mover a página. Use dois dedos para mover e dar zoom a qualquer momento."],
    ["Eraser mode", "Modo de borrador", "وضع الممحاة", "Mòd gonm", "Mode gomme", "Habka tirtirka", "Chế độ tẩy", "橡皮模式", "Modo da borracha"],
    ["Part", "Parte", "جزء", "Yon pati", "Partie", "Qayb", "Một phần", "部分", "Parte"],
    ["All", "Todo", "الكل", "Tout", "Tout", "Dhammaan", "Tất cả", "全部", "Tudo"],
    ["Erase one part of a line or arrow. To erase a shape or text, tap All.", "Borra una parte de una línea o flecha. Para borrar una forma o un texto, toca Todo.", "امسح جزءًا من خط أو سهم. لمسح شكل أو نص، اضغط «الكل».", "Efase yon pati nan yon liy oswa yon flèch. Pou efase yon fòm oswa tèks, peze Tout.", "Efface une partie d’un trait ou d’une flèche. Pour effacer une forme ou un texte, touche Tout.", "Tirtir qayb ka mid ah xarriiq ama fallaar. Si aad u tirtirto qaab ama qoraal, taabo Dhammaan.", "Tẩy một phần của đường hoặc mũi tên. Để tẩy hình hoặc chữ, chạm Tất cả.", "擦掉线或箭头的一部分。要擦掉形状或文字，点“全部”。", "Apague uma parte de uma linha ou seta. Para apagar uma forma ou texto, toque em Tudo."],
    ["Tap a line, shape or text to erase all of it.", "Toca una línea, forma o texto para borrarlo entero.", "اضغط على خط أو شكل أو نص لمسحه كله.", "Peze sou yon liy, yon fòm oswa tèks pou efase l nèt.", "Touche un trait, une forme ou un texte pour l’effacer en entier.", "Taabo xarriiq, qaab ama qoraal si aad dhammaan u tirtirto.", "Chạm vào đường, hình hoặc chữ để tẩy hết.", "点一下线、形状或文字，就能整个擦掉。", "Toque em uma linha, forma ou texto para apagar tudo."],
    ["Eraser size", "Tamaño del borrador", "حجم الممحاة", "Gwosè gonm nan", "Taille de la gomme", "Cabbirka tirtiraha", "Cỡ tẩy", "橡皮大小", "Tamanho da borracha"],
    ["Tap something to choose it. Drag it to move it. Drag the white circles to change its size. Press Color to change its color.", "Toca algo para elegirlo. Arrástralo para moverlo. Arrastra los círculos blancos para cambiar su tamaño. Toca Color para cambiar su color.", "اضغط على شيء لاختياره. اسحبه لتحريكه. اسحب الدوائر البيضاء لتغيير حجمه. اضغط «اللون» لتغيير لونه.", "Peze sou yon bagay pou chwazi l. Trennen l pou deplase l. Trennen ti wonn blan yo pou chanje gwosè l. Peze Koulè pou chanje koulè l.", "Touche un élément pour le choisir. Fais-le glisser pour le déplacer. Fais glisser les cercles blancs pour changer sa taille. Touche Couleur pour changer sa couleur.", "Taabo wax si aad u doorato. Jiid si aad u dhaqaajiso. Jiid goobooyinka cad si aad cabbirkiisa u beddesho. Riix Midab si aad midabkiisa u beddesho.", "Chạm vào một thứ để chọn. Kéo để di chuyển. Kéo các vòng tròn trắng để đổi kích thước. Bấm Màu để đổi màu.", "点一下来选中它。拖动来移动它。拖动白色圆圈来改变大小。按“颜色”来改颜色。", "Toque em algo para escolher. Arraste para mover. Arraste os círculos brancos para mudar o tamanho. Toque em Cor para mudar a cor."],
    ["Shape", "Forma", "الشكل", "Fòm", "Forme", "Qaab", "Hình", "形状", "Forma"],
    ["Change shape", "Cambiar forma", "تغيير الشكل", "Chanje fòm", "Changer la forme", "Beddel qaabka", "Đổi hình", "更改形状", "Mudar a forma"],
    ["Fill", "Relleno", "التعبئة", "Ranpli", "Remplissage", "Buuxi", "Tô màu", "填充", "Preenchimento"],
    ["Line style", "Estilo de línea", "نمط الخط", "Stil liy", "Style de trait", "Qaabka xarriiqda", "Kiểu đường", "线条样式", "Estilo da linha"],
    ["Solid", "Continua", "متصل", "Plen", "Plein", "Adag", "Liền", "实线", "Contínua"],
    ["Dashed", "Discontinua", "متقطع", "An tirè", "Tirets", "Jajab", "Nét đứt", "虚线", "Tracejada"],
    ["Dotted", "Punteada", "منقط", "An pwen", "Pointillés", "Dhibco", "Chấm", "点线", "Pontilhada"],
    ["None", "Ninguno", "لا شيء", "Okenn", "Aucun", "Midna", "Không", "无", "Nenhum"],
    ["Light", "Claro", "فاتح", "Klè", "Clair", "Khafiif", "Nhạt", "浅色", "Claro"],
    ["Brightness", "Brillo", "السطوع", "Klète", "Luminosité", "Iftiinka", "Độ sáng", "亮度", "Brilho"],
    ["Thickness", "Grosor", "السُّمك", "Epesè", "Épaisseur", "Dhumucda", "Độ dày", "粗细", "Espessura"],
    ["Pen type", "Tipo de lápiz", "نوع القلم", "Kalite plim", "Type de stylo", "Nooca qalinka", "Loại bút", "笔的类型", "Tipo de caneta"],
    ["Text size", "Tamaño del texto", "حجم النص", "Gwosè tèks", "Taille du texte", "Cabbirka qoraalka", "Cỡ chữ", "文字大小", "Tamanho do texto"],
    ["Tap the page, then type.", "Toca la página y luego escribe.", "اضغط على الصفحة ثم اكتب.", "Peze sou paj la, epi tape.", "Touche la page, puis écris.", "Taabo bogga, kadib qor.", "Chạm vào trang rồi gõ chữ.", "点一下页面，然后输入。", "Toque na página e depois digite."],
    ["Drag a corner circle to resize, or the side circles to change width.", "Arrastra un círculo de una esquina para cambiar el tamaño, o los de los lados para cambiar el ancho.", "اسحب دائرة الزاوية لتغيير الحجم، أو الدوائر الجانبية لتغيير العرض.", "Trennen yon wonn nan kwen an pou chanje gwosè, oswa wonn sou kote yo pou chanje lajè.", "Fais glisser un cercle de coin pour changer la taille, ou ceux des côtés pour changer la largeur.", "Jiid goobada geeska si aad cabbirka u beddesho, ama goobooyinka dhinacyada si aad ballaca u beddesho.", "Kéo vòng tròn ở góc để đổi kích thước, hoặc vòng tròn ở cạnh để đổi chiều rộng.", "拖动角上的圆圈改变大小，拖动侧边的圆圈改变宽度。", "Arraste um círculo do canto para mudar o tamanho, ou os dos lados para mudar a largura."],
    ["Zoomed in: pen automatically draws finer detail.", "Con zoom: el lápiz dibuja más fino automáticamente.", "عند التكبير: يرسم القلم تفاصيل أدق تلقائيًا.", "Lè w zoume: plim nan desine pi fen otomatikman.", "Zoom actif : le stylo dessine plus fin automatiquement.", "Markii la weyneeyo: qalinku si toos ah ayuu u sawiraa faahfaahin yar.", "Khi phóng to: bút tự vẽ nét mảnh hơn.", "放大时：笔会自动画得更细。", "Com zoom: a caneta desenha mais fino automaticamente."],
    // the server's messages to students (server.js), word for word: #err shows them in English and the scan below swaps them, so a language change re-translates them too
    ["Class not found. Check the code.", "No se encontró la clase. Revisa el código.", "لم يتم العثور على الصف. تحقق من الرمز.", "Nou pa jwenn klas la. Tcheke kòd la.", "Classe introuvable. Vérifie le code.", "Fasalka lama helin. Hubi koodhka.", "Không tìm thấy lớp. Hãy kiểm tra mã.", "找不到这个班级。请检查代码。", "Turma não encontrada. Confira o código."],
    ["Those initials are already in use. Ask your teacher if that is you.", "Esas iniciales ya están en uso. Pregunta a tu docente si eres tú.", "هذه الأحرف الأولى مستخدمة بالفعل. اسأل معلمك إن كانت لك.", "Premye lèt sa yo deja pran. Mande pwofesè ou si se ou.", "Ces initiales sont déjà prises. Demande à ton enseignant si c’est toi.", "Xarfahaas horeba waa la isticmaalayaa. Weydii macallinkaaga haddii adiga tahay.", "Chữ cái đầu này đã có người dùng. Hãy hỏi thầy/cô nếu đó là em.", "这些首字母已被使用。如果是你，请问老师。", "Essas iniciais já estão em uso. Pergunte ao seu professor se é você."],
    ["Pick your initials from the list.", "Elige tus iniciales de la lista.", "اختر أحرفك الأولى من القائمة.", "Chwazi premye lèt non ou nan lis la.", "Choisis tes initiales dans la liste.", "Ka dooro xarfahaaga liiska.", "Chọn chữ cái đầu tên của em trong danh sách.", "从列表里选你的首字母。", "Escolha suas iniciais na lista."],
    ["Class is full", "La clase está llena", "الصف ممتلئ", "Klas la plen", "La classe est complète", "Fasalku waa buuxaa", "Lớp đã đủ người", "班级已满", "A turma está cheia"],
    ["That class has finished. Type the code your teacher gives you.", "Esa clase terminó. Escribe el código que te dé tu docente.", "انتهى ذلك الصف. اكتب الرمز الذي يعطيك إياه معلمك.", "Klas sa a fini. Tape kòd pwofesè ou ba ou a.", "Cette classe est terminée. Écris le code que ton enseignant te donne.", "Fasalkaas wuu dhammaaday. Qor koodhka macallinkaagu ku siiyo.", "Lớp đó đã kết thúc. Hãy nhập mã thầy/cô đưa cho em.", "那节课已经结束了。请输入老师给你的代码。", "Essa turma terminou. Digite o código que seu professor der."],
    ["Too many connections from this network. Try again in a minute.", "Hay demasiadas conexiones desde esta red. Inténtalo de nuevo en un minuto.", "اتصالات كثيرة جدًا من هذه الشبكة. حاول مرة أخرى بعد دقيقة.", "Twòp koneksyon sou rezo sa a. Eseye ankò nan yon minit.", "Trop de connexions depuis ce réseau. Réessaie dans une minute.", "Xiriirro aad u badan ayaa ka yimid shabakaddan. Isku day mar kale hal daqiiqo kadib.", "Có quá nhiều kết nối từ mạng này. Hãy thử lại sau một phút.", "这个网络的连接太多了。请一分钟后再试。", "Muitas conexões nesta rede. Tente de novo em um minuto."],
    ["Your teacher updated the class list. Join again.", "Tu docente actualizó la lista de la clase. Vuelve a unirte.", "حدّث معلمك قائمة الصف. انضم مرة أخرى.", "Pwofesè ou a mete lis klas la ajou. Antre ankò.", "Ton enseignant a mis à jour la liste de la classe. Rejoins-la à nouveau.", "Macallinkaagu wuu cusboonaysiiyay liiska fasalka. Dib u biir.", "Thầy/cô đã cập nhật danh sách lớp. Hãy vào lại.", "老师更新了班级名单。请重新加入。", "Seu professor atualizou a lista da turma. Entre de novo."],
    ["You left the class. Join again with the code when your teacher says.", "Saliste de la clase. Vuelve a unirte con el código cuando tu docente lo diga.", "غادرت الصف. انضم مرة أخرى بالرمز عندما يخبرك معلمك.", "Ou kite klas la. Antre ankò ak kòd la lè pwofesè ou di w.", "Tu as quitté la classe. Rejoins-la avec le code quand ton enseignant le dit.", "Waad ka baxday fasalka. Dib ugu biir koodhka marka macallinkaagu yiraahdo.", "Em đã rời lớp. Hãy vào lại bằng mã khi thầy/cô bảo.", "你已离开班级。老师说可以时，用代码重新加入。", "Você saiu da turma. Entre de novo com o código quando seu professor disser."],
    ["Your teacher reset your sign-in. Join again.", "Tu docente reinició tu acceso. Vuelve a unirte.", "أعاد معلمك ضبط تسجيل دخولك. انضم مرة أخرى.", "Pwofesè ou a reyinisyalize koneksyon ou. Antre ankò.", "Ton enseignant a réinitialisé ta connexion. Rejoins la classe à nouveau.", "Macallinkaagu dib ayuu u dejiyay gelitaankaaga. Dib u biir.", "Thầy/cô đã đặt lại đăng nhập của em. Hãy vào lại.", "老师重置了你的登录。请重新加入。", "Seu professor reiniciou seu acesso. Entre de novo."],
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
  const SKIP = '#q, .nc, #pcl, #pick, #tm, #sortlive, #mplive, script, style, textarea, canvas, #langpanel .lopt'; // (the last few build their words with t())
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
  function set(c) {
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
