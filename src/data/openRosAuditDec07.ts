export type MissingOpenROCategory = 'CUSTOMER_FLEET' | 'WOOLWINE_INTERNAL';

export interface MissingOpenROAuditItem {
  roNumber: string;
  customerName: string;
  make: string;
  cwi: string;
  advisorCode: string;
  vin: string;
  category: MissingOpenROCategory;
  auditNote?: string;
}

export const OPEN_ROS_AUDIT_REPORT_DATE = '12/07/26 11:38:13';
export const OPEN_ROS_AUDIT_STORE = '01 - WOOLWINE FORD LINC MERC INC (SERVC02)';

export const MISSING_OPEN_ROS_DEC07: MissingOpenROAuditItem[] = [
  // Customer / Fleet / Outside ROs (44)
  { roNumber: '37932', customerName: 'GARY CREEL', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '3C6UR5DJ8TG235163', category: 'CUSTOMER_FLEET' },
  { roNumber: '37931', customerName: 'JAMES BOYD THOMAS', make: 'RAM', cwi: 'CWI', advisorCode: '0523', vin: '3C63R5TL7TG209944', category: 'CUSTOMER_FLEET' },
  { roNumber: '37930', customerName: 'LAWANDA GLENN', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '3C6UR5CL5JG136946', category: 'CUSTOMER_FLEET' },
  { roNumber: '37929', customerName: "BUDDY'S AUTOMOTIVE", make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '3C7WRNEL8GG121299', category: 'CUSTOMER_FLEET' },
  { roNumber: '37928', customerName: 'STEVE LUCKEY', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '3C63RRJL4JG220360', category: 'CUSTOMER_FLEET' },
  { roNumber: '37923', customerName: 'LARRY HOLMES SR', make: 'RAM', cwi: 'WI', advisorCode: '0826', vin: '3C63RRGL5TG343207', category: 'CUSTOMER_FLEET' },
  { roNumber: '37914', customerName: 'MARY ANNA SHOWS', make: 'JE', cwi: 'WI', advisorCode: '0523', vin: '1C4SJVBP7SS541874', category: 'CUSTOMER_FLEET' },
  { roNumber: '37910', customerName: 'HALEY MCCRAY', make: 'JE', cwi: 'WI', advisorCode: '0523', vin: '1C4HJXDN8NW227224', category: 'CUSTOMER_FLEET' },
  { roNumber: '37907', customerName: 'ELI GREEN', make: 'RAM', cwi: 'WI', advisorCode: '0523', vin: '1C6SRFLPXTN258311', category: 'CUSTOMER_FLEET' },
  { roNumber: '37902', customerName: 'RACHEL GOLEMAN', make: 'JE', cwi: 'I', advisorCode: '0523', vin: '1C4SJUBP9RS177509', category: 'CUSTOMER_FLEET', auditNote: 'Same VIN as RO 37696' },
  { roNumber: '37894', customerName: 'STEVE LUCKEY', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '3C6UR5FL8NG127532', category: 'CUSTOMER_FLEET' },
  { roNumber: '37887', customerName: 'DARLENE MCDONALD', make: 'JE', cwi: 'WI', advisorCode: '0826', vin: 'ZACNJDB18PPP53972', category: 'CUSTOMER_FLEET' },
  { roNumber: '37883', customerName: 'SAMMY REDMON', make: 'FT', cwi: 'CI', advisorCode: '0523', vin: '1FTFW1EF7CFB21363', category: 'CUSTOMER_FLEET' },
  { roNumber: '37865', customerName: 'JARED BEARD', make: 'FT', cwi: 'CI', advisorCode: '0523', vin: '1FD7X2B60CED25421', category: 'CUSTOMER_FLEET' },
  { roNumber: '37856', customerName: 'TELEPAK NETWORKS INC', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '1C6RR6FG0PS594356', category: 'CUSTOMER_FLEET', auditNote: 'In Log under typo RO# 374856' },
  { roNumber: '37849', customerName: 'LARRY WAYNE W JOHNSON', make: 'RAM', cwi: 'CWI', advisorCode: '0523', vin: '3C63RRGL1JG241478', category: 'CUSTOMER_FLEET' },
  { roNumber: '37847', customerName: 'JASPER COUNTY SHERIFF', make: 'RAM', cwi: 'CI', advisorCode: '0523', vin: '1C6SRFJP8SN547575', category: 'CUSTOMER_FLEET', auditNote: 'Same VIN as RO 37846' },
  { roNumber: '37846', customerName: 'JASPER COUNTY SHERIFF', make: 'RAM', cwi: 'CWI', advisorCode: '0523', vin: '1C6SRFJP8SN547575', category: 'CUSTOMER_FLEET', auditNote: 'Same VIN as RO 37847' },
  { roNumber: '37843', customerName: 'BOBBY HINTON', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '1C6SRFFP2SN640570', category: 'CUSTOMER_FLEET' },
  { roNumber: '37842', customerName: 'MYA MCLAURIN', make: 'DO', cwi: 'CI', advisorCode: '0826', vin: '1B3EL46X96N151196', category: 'CUSTOMER_FLEET' },
  { roNumber: '37819', customerName: 'WINDSTREAM', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '3C7WRKAJ0NG255823', category: 'CUSTOMER_FLEET' },
  { roNumber: '37815', customerName: 'TOM MARTIN DAVIS JR', make: 'JE', cwi: 'CI', advisorCode: '0826', vin: '1C4HJXDN6LW225359', category: 'CUSTOMER_FLEET' },
  { roNumber: '37776', customerName: 'GEORGE POLLITZ', make: 'HO', cwi: 'CI', advisorCode: '0826', vin: '2HGFA16969H510057', category: 'CUSTOMER_FLEET' },
  { roNumber: '37773', customerName: 'RANDOLPH FELDER', make: 'JE', cwi: 'CI', advisorCode: '0523', vin: '1C4HJXEM3PW532189', category: 'CUSTOMER_FLEET' },
  { roNumber: '37697', customerName: 'RACHAEL BOURN', make: 'JE', cwi: 'WI', advisorCode: '0826', vin: '1C4SJSBPXRS195151', category: 'CUSTOMER_FLEET' },
  { roNumber: '37676', customerName: 'CITY OF LAUREL', make: 'DT', cwi: 'WI', advisorCode: '0523', vin: '1C4SDJFT6SC544203', category: 'CUSTOMER_FLEET' },
  { roNumber: '37650', customerName: '84 EXPRESS AUTO SALES', make: 'JE', cwi: 'CI', advisorCode: '0826', vin: 'ZACNJAB17LPL99192', category: 'CUSTOMER_FLEET' },
  { roNumber: '37636', customerName: 'WESLEY PATTERSON', make: 'JE', cwi: 'CWI', advisorCode: '0826', vin: '1C4RJJEG4P8700549', category: 'CUSTOMER_FLEET' },
  { roNumber: '37624', customerName: 'PHILLIP W HOLDEMAN', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '1C6SRFFT7PN674928', category: 'CUSTOMER_FLEET' },
  { roNumber: '37582', customerName: 'SIDNEY JONES', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '3C6MRVJG1ME579651', category: 'CUSTOMER_FLEET', auditNote: 'Same VIN as RO 37675' },
  { roNumber: '37530', customerName: 'CURTIS MCLAURIN', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '1C6RR6LT8HS761145', category: 'CUSTOMER_FLEET' },
  { roNumber: '37505', customerName: 'LAUREN J WALKER', make: 'JE', cwi: 'CI', advisorCode: '0826', vin: '1C4BJWEG8CL220407', category: 'CUSTOMER_FLEET' },
  { roNumber: '37468', customerName: 'TIRANESIA GAMBLE', make: 'DT', cwi: 'CI', advisorCode: '0826', vin: '3C4PDCBB6KT852457', category: 'CUSTOMER_FLEET' },
  { roNumber: '37435', customerName: 'VIVINT SMART HOME', make: 'CT', cwi: 'CI', advisorCode: '0826', vin: '1GCGSCEC9R1109951', category: 'CUSTOMER_FLEET' },
  { roNumber: '37362', customerName: 'TATE ERVIN', make: 'RAM', cwi: 'WI', advisorCode: '0523', vin: '3C63R5DL8TG210132', category: 'CUSTOMER_FLEET' },
  { roNumber: '37216', customerName: 'DELWYN HAVENS', make: 'RAM', cwi: 'WI', advisorCode: '0523', vin: '3C6UR5NL9NG143496', category: 'CUSTOMER_FLEET' },
  { roNumber: '37202', customerName: 'CLINT COLLINS', make: 'RAM', cwi: 'WI', advisorCode: '0826', vin: '3C63RRGL6TG155201', category: 'CUSTOMER_FLEET' },
  { roNumber: '37121', customerName: 'ELVIS HOOD', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '3C63R5DL7SG517094', category: 'CUSTOMER_FLEET' },
  { roNumber: '37066', customerName: 'HENRY DENNIS', make: 'DO', cwi: 'CI', advisorCode: '0523', vin: '2C3CDYAG2EH225703', category: 'CUSTOMER_FLEET' },
  { roNumber: '37035', customerName: 'THOMAS JOHNSON', make: 'RAM', cwi: 'CWI', advisorCode: '0523', vin: '3C7WRTCL9RG312692', category: 'CUSTOMER_FLEET' },
  { roNumber: '36815', customerName: 'SOUTH CENTRAL MEDICAL CEN', make: 'RAM', cwi: 'WI', advisorCode: '0826', vin: '3C6MRVHG0PE560468', category: 'CUSTOMER_FLEET' },
  { roNumber: '36541', customerName: 'ERIC MCCULLUM', make: 'DO', cwi: 'CI', advisorCode: '0523', vin: '2C3CDXGJ9JH172926', category: 'CUSTOMER_FLEET' },
  { roNumber: '36419', customerName: 'MALIK MICKEL', make: 'JE', cwi: 'CI', advisorCode: '0523', vin: '1C4RJFJM8FC741786', category: 'CUSTOMER_FLEET' },
  { roNumber: '35937', customerName: 'IESHA PARKMAN', make: 'JE', cwi: 'I', advisorCode: '0732', vin: 'ZACJCBBB0JPH02299', category: 'CUSTOMER_FLEET' },

  // Woolwine Internal / Inventory ROs (22)
  { roNumber: '37926', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '3C6UR5DJ3TG235278', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37924', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CWI', advisorCode: '0523', vin: '1C6SRFFT8TN348467', category: 'WOOLWINE_INTERNAL', auditNote: 'Same VIN as RO 37896' },
  { roNumber: '37919', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '3C63RRHL0VG421224', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37918', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'WI', advisorCode: '0826', vin: '1C4PJXDG0VW603188', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37917', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '3C63R5DL4VG422822', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37916', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '1C6SRFGT5VN605506', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37911', customerName: 'WOOLWINE CDJR INC', make: 'CT', cwi: 'CI', advisorCode: '0523', vin: '1GNSKDKD7PR410978', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37903', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'WI', advisorCode: '0523', vin: '3C63R3PL3VG423735', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37897', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CWI', advisorCode: '0523', vin: '1C6SRFFT0TN418723', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37896', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'WI', advisorCode: '0523', vin: '1C6SRFFT8TN348467', category: 'WOOLWINE_INTERNAL', auditNote: 'Same VIN as RO 37924' },
  { roNumber: '37882', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CWI', advisorCode: '0826', vin: '1C6RRRET8NN276091', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37878', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'I', advisorCode: '0826', vin: '1C4RJJBG5PC545014', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37873', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'CWI', advisorCode: '0826', vin: '1C4PJXDG5VW603509', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37864', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'CI', advisorCode: '0523', vin: '3C4NJDBN6TT169854', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37863', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'CI', advisorCode: '0523', vin: '3C4NJDBN1TT242841', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37855', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CI', advisorCode: '0826', vin: '1C6SRFFT6VN607444', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37839', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'WI', advisorCode: '0826', vin: '1C6SRFLT0VN556429', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37832', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'CWI', advisorCode: '0826', vin: '1C4PJXDG4VW598206', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37539', customerName: 'WOOLWINE FORD LINCOLN, IN', make: 'DT', cwi: 'CI', advisorCode: '0826', vin: 'ZACPDFDW7R3A25903', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37497', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'CWI', advisorCode: '0826', vin: '1C4RJKAR3V8157012', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '37323', customerName: 'WOOLWINE CDJR INC', make: 'RAM', cwi: 'CI', advisorCode: '0523', vin: '3C6UR5DJ0JG577351', category: 'WOOLWINE_INTERNAL' },
  { roNumber: '36894', customerName: 'WOOLWINE CDJR INC', make: 'JE', cwi: 'CI', advisorCode: '0826', vin: '1C4PJXEG7RW254373', category: 'WOOLWINE_INTERNAL' },
];
