// Elenco curato a mano: codice|città|aeroporto|paese|lat|lon (coordinate arrotondate, bastano per le distanze).
// Un aeroporto che manca si può comunque usare scrivendone il codice IATA di 3 lettere.
const RAW = `FLR|Firenze|Peretola|Italia|43.81|11.20
PSA|Pisa|Galilei|Italia|43.68|10.39
BLQ|Bologna|Marconi|Italia|44.53|11.29
FCO|Roma|Fiumicino|Italia|41.80|12.25
CIA|Roma|Ciampino|Italia|41.80|12.59
MXP|Milano|Malpensa|Italia|45.63|8.72
LIN|Milano|Linate|Italia|45.45|9.28
BGY|Milano|Bergamo Orio al Serio|Italia|45.67|9.70
VCE|Venezia|Marco Polo|Italia|45.51|12.35
TSF|Venezia|Treviso|Italia|45.65|12.19
VRN|Verona|Villafranca|Italia|45.40|10.89
TRN|Torino|Caselle|Italia|45.20|7.65
GOA|Genova|Colombo|Italia|44.41|8.84
TRS|Trieste|Ronchi dei Legionari|Italia|45.83|13.47
PMF|Parma|Verdi|Italia|44.82|10.30
RMI|Rimini|Fellini|Italia|44.02|12.61
AOI|Ancona|Falconara|Italia|43.62|13.36
PEG|Perugia|San Francesco|Italia|43.10|12.51
PSR|Pescara|Abruzzo|Italia|42.43|14.18
NAP|Napoli|Capodichino|Italia|40.88|14.29
BRI|Bari|Palese|Italia|41.14|16.76
BDS|Brindisi|Salento|Italia|40.66|17.95
SUF|Lamezia Terme|Lamezia Terme|Italia|38.91|16.24
REG|Reggio Calabria|Tito Minniti|Italia|38.07|15.65
CTA|Catania|Fontanarossa|Italia|37.47|15.07
CIY|Comiso|Comiso|Italia|36.99|14.61
PMO|Palermo|Falcone Borsellino|Italia|38.18|13.10
TPS|Trapani|Birgi|Italia|37.91|12.49
CAG|Cagliari|Elmas|Italia|39.25|9.05
OLB|Olbia|Costa Smeralda|Italia|40.90|9.52
AHO|Alghero|Fertilia|Italia|40.63|8.29
LMP|Lampedusa|Lampedusa|Italia|35.50|12.62
PNL|Pantelleria|Pantelleria|Italia|36.82|11.97
EBA|Isola d'Elba|Marina di Campo|Italia|42.76|10.24
LHR|Londra|Heathrow|Regno Unito|51.47|-0.45
LGW|Londra|Gatwick|Regno Unito|51.15|-0.19
STN|Londra|Stansted|Regno Unito|51.89|0.24
LTN|Londra|Luton|Regno Unito|51.87|-0.37
LCY|Londra|City|Regno Unito|51.51|0.06
MAN|Manchester|Manchester|Regno Unito|53.35|-2.27
LPL|Liverpool|John Lennon|Regno Unito|53.33|-2.85
BHX|Birmingham|Birmingham|Regno Unito|52.45|-1.75
BRS|Bristol|Bristol|Regno Unito|51.38|-2.72
EDI|Edimburgo|Edimburgo|Regno Unito|55.95|-3.37
GLA|Glasgow|Glasgow|Regno Unito|55.87|-4.43
BFS|Belfast|International|Regno Unito|54.66|-6.22
DUB|Dublino|Dublino|Irlanda|53.42|-6.27
ORK|Cork|Cork|Irlanda|51.84|-8.49
SNN|Shannon|Shannon|Irlanda|52.70|-8.92
CDG|Parigi|Charles de Gaulle|Francia|49.01|2.55
ORY|Parigi|Orly|Francia|48.73|2.36
BVA|Parigi|Beauvais|Francia|49.45|2.11
NCE|Nizza|Costa Azzurra|Francia|43.66|7.21
MRS|Marsiglia|Provenza|Francia|43.44|5.21
LYS|Lione|Saint-Exupéry|Francia|45.73|5.08
TLS|Tolosa|Blagnac|Francia|43.63|1.37
BOD|Bordeaux|Mérignac|Francia|44.83|-0.72
NTE|Nantes|Atlantique|Francia|47.15|-1.61
AJA|Ajaccio|Ajaccio|Francia|41.92|8.80
BIA|Bastia|Bastia|Francia|42.55|9.48
AMS|Amsterdam|Schiphol|Paesi Bassi|52.31|4.76
EIN|Eindhoven|Eindhoven|Paesi Bassi|51.45|5.37
RTM|Rotterdam|Rotterdam|Paesi Bassi|51.96|4.44
BRU|Bruxelles|Zaventem|Belgio|50.90|4.48
CRL|Bruxelles|Charleroi|Belgio|50.46|4.45
LUX|Lussemburgo|Lussemburgo|Lussemburgo|49.63|6.21
FRA|Francoforte|Francoforte|Germania|50.03|8.57
HHN|Francoforte|Hahn|Germania|49.95|7.26
MUC|Monaco di Baviera|Monaco|Germania|48.35|11.79
FMM|Memmingen|Memmingen|Germania|47.99|10.24
BER|Berlino|Brandeburgo|Germania|52.37|13.50
HAM|Amburgo|Amburgo|Germania|53.63|9.99
DUS|Düsseldorf|Düsseldorf|Germania|51.29|6.77
CGN|Colonia|Bonn|Germania|50.87|7.14
STR|Stoccarda|Stoccarda|Germania|48.69|9.22
NUE|Norimberga|Norimberga|Germania|49.50|11.08
ZRH|Zurigo|Kloten|Svizzera|47.46|8.55
GVA|Ginevra|Cointrin|Svizzera|46.24|6.11
BSL|Basilea|Mulhouse|Svizzera|47.59|7.53
VIE|Vienna|Schwechat|Austria|48.11|16.57
SZG|Salisburgo|Mozart|Austria|47.79|13.00
INN|Innsbruck|Innsbruck|Austria|47.26|11.34
MAD|Madrid|Barajas|Spagna|40.47|-3.56
BCN|Barcellona|El Prat|Spagna|41.30|2.08
GRO|Barcellona|Girona|Spagna|41.90|2.76
REU|Barcellona|Reus|Spagna|41.15|1.17
VLC|Valencia|Manises|Spagna|39.49|-0.48
ALC|Alicante|Elche|Spagna|38.28|-0.56
AGP|Malaga|Costa del Sol|Spagna|36.67|-4.50
SVQ|Siviglia|San Pablo|Spagna|37.42|-5.89
BIO|Bilbao|Loiu|Spagna|43.30|-2.91
SCQ|Santiago di Compostela|Lavacolla|Spagna|42.90|-8.42
PMI|Palma di Maiorca|Son Sant Joan|Spagna|39.55|2.74
IBZ|Ibiza|Ibiza|Spagna|38.87|1.37
MAH|Minorca|Mahón|Spagna|39.86|4.22
TFS|Tenerife|Sud|Spagna|28.04|-16.57
TFN|Tenerife|Nord|Spagna|28.48|-16.34
LPA|Gran Canaria|Las Palmas|Spagna|27.93|-15.39
ACE|Lanzarote|Lanzarote|Spagna|28.95|-13.61
FUE|Fuerteventura|Fuerteventura|Spagna|28.45|-13.86
LIS|Lisbona|Humberto Delgado|Portogallo|38.77|-9.13
OPO|Porto|Sá Carneiro|Portogallo|41.24|-8.68
FAO|Faro|Faro|Portogallo|37.01|-7.97
FNC|Madeira|Funchal|Portogallo|32.69|-16.78
PDL|Azzorre|Ponta Delgada|Portogallo|37.74|-25.70
CPH|Copenaghen|Kastrup|Danimarca|55.62|12.65
BLL|Billund|Billund|Danimarca|55.74|9.15
ARN|Stoccolma|Arlanda|Svezia|59.65|17.92
GOT|Göteborg|Landvetter|Svezia|57.66|12.28
OSL|Oslo|Gardermoen|Norvegia|60.19|11.10
TRF|Oslo|Torp|Norvegia|59.19|10.26
BGO|Bergen|Flesland|Norvegia|60.29|5.22
TOS|Tromsø|Langnes|Norvegia|69.68|18.92
HEL|Helsinki|Vantaa|Finlandia|60.32|24.95
RVN|Rovaniemi|Rovaniemi|Finlandia|66.56|25.83
KEF|Reykjavik|Keflavík|Islanda|63.99|-22.61
RIX|Riga|Riga|Lettonia|56.92|23.97
TLL|Tallinn|Tallinn|Estonia|59.41|24.83
VNO|Vilnius|Vilnius|Lituania|54.63|25.29
KUN|Kaunas|Kaunas|Lituania|54.96|24.08
WAW|Varsavia|Chopin|Polonia|52.17|20.97
WMI|Varsavia|Modlin|Polonia|52.45|20.65
KRK|Cracovia|Balice|Polonia|50.08|19.78
KTW|Katowice|Pyrzowice|Polonia|50.47|19.08
WRO|Breslavia|Copernico|Polonia|51.10|16.89
GDN|Danzica|Lech Wałęsa|Polonia|54.38|18.47
PRG|Praga|Václav Havel|Cechia|50.10|14.26
BTS|Bratislava|Štefánik|Slovacchia|48.17|17.21
BUD|Budapest|Ferihegy|Ungheria|47.44|19.26
LJU|Lubiana|Brnik|Slovenia|46.22|14.46
ZAG|Zagabria|Tuđman|Croazia|45.74|16.07
SPU|Spalato|Kaštela|Croazia|43.54|16.30
DBV|Dubrovnik|Čilipi|Croazia|42.56|18.27
ZAD|Zara|Zemunik|Croazia|44.11|15.35
BEG|Belgrado|Tesla|Serbia|44.82|20.31
SJJ|Sarajevo|Sarajevo|Bosnia|43.82|18.33
TGD|Podgorica|Podgorica|Montenegro|42.36|19.25
TIV|Tivat|Tivat|Montenegro|42.40|18.72
TIA|Tirana|Madre Teresa|Albania|41.41|19.72
SKP|Skopje|Skopje|Macedonia del Nord|41.96|21.62
SOF|Sofia|Sofia|Bulgaria|42.70|23.41
OTP|Bucarest|Otopeni|Romania|44.57|26.10
CLJ|Cluj-Napoca|Cluj|Romania|46.79|23.69
IAS|Iași|Iași|Romania|47.18|27.62
RMO|Chișinău|Chișinău|Moldavia|46.93|28.93
ATH|Atene|Venizelos|Grecia|37.94|23.94
SKG|Salonicco|Macedonia|Grecia|40.52|22.97
HER|Creta|Heraklion|Grecia|35.34|25.18
CHQ|Creta|Chania|Grecia|35.53|24.15
RHO|Rodi|Diagoras|Grecia|36.41|28.09
KGS|Kos|Kos|Grecia|36.79|27.09
CFU|Corfù|Capodistria|Grecia|39.60|19.91
ZTH|Zante|Zante|Grecia|37.75|20.88
EFL|Cefalonia|Cefalonia|Grecia|38.12|20.50
JTR|Santorini|Thira|Grecia|36.40|25.48
JMK|Mykonos|Mykonos|Grecia|37.44|25.35
MLA|Malta|Luqa|Malta|35.86|14.48
LCA|Larnaca|Larnaca|Cipro|34.88|33.62
PFO|Pafo|Pafo|Cipro|34.72|32.49
IST|Istanbul|Istanbul|Turchia|41.26|28.74
SAW|Istanbul|Sabiha Gökçen|Turchia|40.90|29.31
AYT|Antalya|Antalya|Turchia|36.90|30.80
ADB|Smirne|Adnan Menderes|Turchia|38.29|27.16
TBS|Tbilisi|Tbilisi|Georgia|41.67|44.95
KUT|Kutaisi|Kutaisi|Georgia|42.18|42.48
EVN|Erevan|Zvartnots|Armenia|40.15|44.40
GYD|Baku|Aliyev|Azerbaigian|40.47|50.05
RAK|Marrakech|Menara|Marocco|31.61|-8.04
CMN|Casablanca|Mohammed V|Marocco|33.37|-7.59
FEZ|Fès|Saïss|Marocco|33.93|-4.98
AGA|Agadir|Al Massira|Marocco|30.33|-9.41
TNG|Tangeri|Ibn Battuta|Marocco|35.73|-5.92
TUN|Tunisi|Cartagine|Tunisia|36.85|10.23
DJE|Djerba|Zarzis|Tunisia|33.88|10.78
ALG|Algeri|Boumediene|Algeria|36.69|3.22
CAI|Il Cairo|International|Egitto|30.12|31.41
HRG|Hurghada|Hurghada|Egitto|27.18|33.80
SSH|Sharm el-Sheikh|Sharm el-Sheikh|Egitto|27.98|34.39
RMF|Marsa Alam|Marsa Alam|Egitto|25.56|34.58
TLV|Tel Aviv|Ben Gurion|Israele|32.01|34.89
AMM|Amman|Regina Alia|Giordania|31.72|35.99
DXB|Dubai|International|Emirati Arabi|25.25|55.36
DWC|Dubai|Al Maktoum|Emirati Arabi|24.90|55.16
AUH|Abu Dhabi|Zayed|Emirati Arabi|24.43|54.65
DOH|Doha|Hamad|Qatar|25.27|51.61
MCT|Mascate|Mascate|Oman|23.59|58.28
RUH|Riyadh|Re Khalid|Arabia Saudita|24.96|46.70
JED|Gedda|Re Abdulaziz|Arabia Saudita|21.68|39.16
SID|Capo Verde|Sal|Capo Verde|16.74|-22.95
BVC|Capo Verde|Boa Vista|Capo Verde|16.14|-22.89
DSS|Dakar|Blaise Diagne|Senegal|14.67|-17.07
LOS|Lagos|Murtala Muhammed|Nigeria|6.58|3.32
ADD|Addis Abeba|Bole|Etiopia|8.98|38.80
NBO|Nairobi|Kenyatta|Kenya|-1.32|36.93
MBA|Mombasa|Moi|Kenya|-4.03|39.59
ZNZ|Zanzibar|Zanzibar|Tanzania|-6.22|39.22
JRO|Kilimangiaro|Kilimangiaro|Tanzania|-3.43|37.07
CPT|Città del Capo|Città del Capo|Sudafrica|-33.97|18.60
JNB|Johannesburg|Tambo|Sudafrica|-26.14|28.25
MRU|Mauritius|Ramgoolam|Mauritius|-20.43|57.68
SEZ|Seychelles|Mahé|Seychelles|-4.67|55.52
TNR|Antananarivo|Ivato|Madagascar|-18.80|47.48
MLE|Malé|Velana|Maldive|4.19|73.53
CMB|Colombo|Bandaranaike|Sri Lanka|7.18|79.88
DEL|Nuova Delhi|Indira Gandhi|India|28.57|77.10
BOM|Mumbai|Shivaji|India|19.09|72.87
KTM|Kathmandu|Tribhuvan|Nepal|27.70|85.36
BKK|Bangkok|Suvarnabhumi|Thailandia|13.69|100.75
DMK|Bangkok|Don Mueang|Thailandia|13.91|100.61
HKT|Phuket|Phuket|Thailandia|8.11|98.32
SIN|Singapore|Changi|Singapore|1.36|103.99
KUL|Kuala Lumpur|KLIA|Malesia|2.75|101.71
DPS|Bali|Denpasar|Indonesia|-8.75|115.17
CGK|Giacarta|Soekarno-Hatta|Indonesia|-6.13|106.66
SGN|Ho Chi Minh|Tan Son Nhat|Vietnam|10.82|106.66
HAN|Hanoi|Noi Bai|Vietnam|21.22|105.81
MNL|Manila|Ninoy Aquino|Filippine|14.51|121.02
HKG|Hong Kong|Chek Lap Kok|Hong Kong|22.31|113.91
PEK|Pechino|Capital|Cina|40.08|116.58
PKX|Pechino|Daxing|Cina|39.51|116.41
PVG|Shanghai|Pudong|Cina|31.14|121.81
CAN|Canton|Baiyun|Cina|23.39|113.30
TPE|Taipei|Taoyuan|Taiwan|25.08|121.23
ICN|Seul|Incheon|Corea del Sud|37.46|126.44
HND|Tokyo|Haneda|Giappone|35.55|139.78
NRT|Tokyo|Narita|Giappone|35.76|140.39
KIX|Osaka|Kansai|Giappone|34.43|135.24
SYD|Sydney|Kingsford Smith|Australia|-33.95|151.18
MEL|Melbourne|Tullamarine|Australia|-37.67|144.84
BNE|Brisbane|Brisbane|Australia|-27.38|153.12
PER|Perth|Perth|Australia|-31.94|115.97
AKL|Auckland|Auckland|Nuova Zelanda|-37.01|174.79
JFK|New York|JFK|Stati Uniti|40.64|-73.78
EWR|New York|Newark|Stati Uniti|40.69|-74.17
LGA|New York|LaGuardia|Stati Uniti|40.78|-73.87
BOS|Boston|Logan|Stati Uniti|42.36|-71.01
PHL|Filadelfia|Filadelfia|Stati Uniti|39.87|-75.24
IAD|Washington|Dulles|Stati Uniti|38.95|-77.46
MIA|Miami|Miami|Stati Uniti|25.80|-80.29
FLL|Miami|Fort Lauderdale|Stati Uniti|26.07|-80.15
MCO|Orlando|Orlando|Stati Uniti|28.43|-81.31
ATL|Atlanta|Hartsfield-Jackson|Stati Uniti|33.64|-84.43
CLT|Charlotte|Douglas|Stati Uniti|35.21|-80.94
ORD|Chicago|O'Hare|Stati Uniti|41.98|-87.90
DFW|Dallas|Fort Worth|Stati Uniti|32.90|-97.04
IAH|Houston|Bush|Stati Uniti|29.98|-95.34
DEN|Denver|Denver|Stati Uniti|39.86|-104.67
LAS|Las Vegas|Harry Reid|Stati Uniti|36.08|-115.15
LAX|Los Angeles|LAX|Stati Uniti|33.94|-118.41
SFO|San Francisco|SFO|Stati Uniti|37.62|-122.38
OAK|San Francisco|Oakland|Stati Uniti|37.72|-122.22
SEA|Seattle|Tacoma|Stati Uniti|47.45|-122.31
HNL|Honolulu|Inouye|Stati Uniti|21.32|-157.92
YYZ|Toronto|Pearson|Canada|43.68|-79.63
YUL|Montréal|Trudeau|Canada|45.47|-73.74
YVR|Vancouver|Vancouver|Canada|49.19|-123.18
MEX|Città del Messico|Juárez|Messico|19.44|-99.07
CUN|Cancún|Cancún|Messico|21.04|-86.87
HAV|L'Avana|José Martí|Cuba|22.99|-82.41
PUJ|Punta Cana|Punta Cana|Rep. Dominicana|18.57|-68.36
SDQ|Santo Domingo|Las Américas|Rep. Dominicana|18.43|-69.67
SJO|San José|Santamaría|Costa Rica|9.99|-84.21
PTY|Panama|Tocumen|Panama|9.07|-79.38
BOG|Bogotà|El Dorado|Colombia|4.70|-74.15
CTG|Cartagena|Núñez|Colombia|10.44|-75.51
UIO|Quito|Mariscal Sucre|Ecuador|-0.13|-78.36
LIM|Lima|Jorge Chávez|Perù|-12.02|-77.11
GRU|San Paolo|Guarulhos|Brasile|-23.43|-46.47
GIG|Rio de Janeiro|Galeão|Brasile|-22.81|-43.25
FOR|Fortaleza|Pinto Martins|Brasile|-3.78|-38.53
SSA|Salvador|Bahia|Brasile|-12.91|-38.33
EZE|Buenos Aires|Ezeiza|Argentina|-34.82|-58.54
SCL|Santiago del Cile|Benítez|Cile|-33.39|-70.79`;

export const AIRPORTS = RAW.split('\n').map((r) => {
  const [code, city, name, country, lat, lon] = r.split('|');
  return { code, city, name, country, lat: +lat, lon: +lon };
});
export const BY_CODE = new Map(AIRPORTS.map((a) => [a.code, a]));
